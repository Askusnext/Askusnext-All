import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, Between, In, LessThan, MoreThanOrEqual, Repository } from 'typeorm';
import type { AuthUser } from '../common/access';
import { User } from '../identity/identity.entities';
import { PettyCashEntry } from '../petty-cash/petty-cash.entities';
import { CompanyExpense, EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './company-expense.entities';
import { type ClosedItem, summariseCompany } from './company-performance';
import { DashboardService } from './dashboard.service';
import { LoanDetails } from './loan-details.entities';
import { istDate, monthBack, periodOf } from './period';
import { ProductOrder } from './product-order.entity';
import { Ticket } from './solutions.entities';

export interface ExpenseInput { kind: 'IN' | 'OUT'; entryDate: string; category: string; amount: number; party?: string; notes?: string }

/** With one month chosen, the months shown beside each other. */
const TREND = 6;
/** What the company earned, gave away and spent. For the Super Admin alone: the controller refuses everyone else. */
@Injectable()
export class CompanyPerformanceService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(CompanyExpense) private readonly entries: Repository<CompanyExpense>,
    private readonly dashboard: DashboardService,
  ) {}

  async report(user: AuthUser, asked?: string) {
    const period = periodOf(asked);
    const months = period.isMonth ? Array.from({ length: TREND }, (_, i) => monthBack(period.key, TREND - 1 - i)) : period.months;
    const first = period.isMonth ? `${months[0]}-01` : period.from;
    const from = new Date(`${first}T00:00:00+05:30`);
    const { end } = period;
    const days = Between(first, period.to);
    const m = this.tickets.manager;

    const [closed, entries, petty, orders, collections] = await Promise.all([
      this.tickets.createQueryBuilder('t')
        .select(['t.id', 't.ticketNumber', 't.ticketType', 't.customerName', 't.closedAt', 't.createdById', 't.assignedToId', 't.assignedToName', 't.referredById', 't.referredByName', 't.newPolicy', 't.cashback', 't.payment', 't.creditCardTicketData'])
        .where(`t.isDraft = false AND t.status = 'Closed' AND t.closedAt >= :from AND t.closedAt < :end`, { from, end })
        .orderBy('t.closedAt', 'DESC').getMany(),
      this.entries.find({ where: { entryDate: days }, order: { entryDate: 'DESC', createdAt: 'DESC' } }),
      m.getRepository(PettyCashEntry).find({ where: { entryDate: days, type: 'OUT' }, select: { entryDate: true, amount: true } }),
      m.getRepository(ProductOrder).find({ where: { status: 'Paid', paidAt: And(MoreThanOrEqual(from), LessThan(end)) }, select: { paidAt: true, amount: true, baseAmount: true } }),
      this.dashboard.getCollections(user, period.key),
    ]);
    const loanIds = closed.filter((t) => t.ticketType === 'Loans').map((t) => t.id);
    const loans = new Map(loanIds.length ? (await m.getRepository(LoanDetails).find({ where: { ticketId: In(loanIds) }, select: { ticketId: true, amount: true } })).map((l) => [l.ticketId, l.amount]) : []);
    const ids = [...new Set(closed.flatMap((t) => [t.assignedToId, t.createdById]).filter((id): id is string => !!id))];
    const names = new Map(ids.length ? (await m.getRepository(User).find({ where: { id: In(ids) } })).map((u) => [u.id, u.fullName ?? u.email ?? u.mobile ?? u.id]) : []);

    const dated = (e: CompanyExpense) => ({ day: e.entryDate, category: e.category, amount: e.amount });
    return {
      ...summariseCompany(closed.map((t): ClosedItem => Object.assign(t, { loanAmount: loans.get(t.id) })), {
        expenses: [...entries.filter((e) => e.kind === 'OUT').map(dated), ...petty.map((p) => ({ day: p.entryDate, category: 'Petty cash', amount: p.amount }))],
        otherIncome: entries.filter((e) => e.kind === 'IN').map(dated),
        sales: orders.map((o) => ({ day: istDate(o.paidAt!), amount: o.amount, baseAmount: o.baseAmount })),
      }, period, months, names),
      collected: collections.achieved, pending: collections.pending,
      entries: entries.filter((e) => e.entryDate >= period.from && e.entryDate <= period.to),
      categories: { OUT: EXPENSE_CATEGORIES, IN: INCOME_CATEGORIES },
    };
  }

  private check(input: ExpenseInput) {
    const { entryDate: d } = input;
    if (Number.isNaN(Date.parse(d)) || !new Date(d).toISOString().startsWith(d)) throw new BadRequestException('Enter a valid date.');
    if (!((input.kind === 'IN' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES) as readonly string[]).includes(input.category)) throw new BadRequestException('Choose a category from the list.');
    return { kind: input.kind, entryDate: d, category: input.category, amount: input.amount, party: input.party?.trim() || null, notes: input.notes?.trim() || null };
  }

  add(user: AuthUser, input: ExpenseInput) {
    return this.entries.save(this.entries.create({ ...this.check(input), createdById: user.id, createdByName: user.name.slice(0, 120) }));
  }

  async change(user: AuthUser, id: string, input: ExpenseInput) {
    const entry = await this.entries.findOneBy({ id });
    if (!entry) throw new NotFoundException('Entry not found.');
    return this.entries.save(Object.assign(entry, this.check(input), { updatedByName: user.name.slice(0, 120) }));
  }

  async remove(id: string) {
    if (!(await this.entries.delete({ id })).affected) throw new NotFoundException('Entry not found.');
    return { ok: true };
  }
}
