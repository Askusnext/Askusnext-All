import { forPartner } from './partner-tickets';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, In, LessThan, MoreThanOrEqual, Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from '../common/access';
import { User } from '../identity/identity.entities';
import { InsuranceDetails } from './insurance-details.entities';
import { Ticket } from './solutions.entities';
import { collectorOf, summariseCollections } from './collections';
import { TicketHistory } from './ticketing.entities';
import { PAYMENT_COLLECTION_TYPES } from './payment-balance';
import { StaffHierarchyService } from './staff-hierarchy.service';
import { TicketAccessService } from './ticket-access.service';
import { EXPIRY, LIVE_POLICY } from './ticket-reports.service';
import { toTmsRole } from './users.service';
import { LoanDetails } from './loan-details.entities';
import { type BusinessItem, computePerformance, loanSegment, monthOf, type PartnerCategory } from './partner-plan';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const OPEN_STATES = ['Open', 'InProgress', 'AwaitingResponse', 'Reopened'];
const DAY_MS = 86_400_000;
const istDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const plusDays = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly access: TicketAccessService,
    private readonly hierarchy: StaffHierarchyService,
  ) {}

  /**
   * Whose dashboard may be shown. Everyone may ask for their own; an Admin may pick someone in their team and a
   * Super Admin anyone. Undefined means no particular person (everything the caller may see).
   */
  async owner(user: AuthUser, userId?: string): Promise<string | undefined> {
    if (!userId || userId === user.id) return userId;
    const scope = await this.hierarchy.staffScope(user);
    if (!scope.all && !scope.ids.includes(userId)) throw new ForbiddenException('You cannot see that person\'s dashboard.');
    return userId;
  }

  /** The people the caller may pick: an Admin's team and themselves, or everyone for a Super Admin. */
  async people(user: AuthUser) {
    const scope = await this.hierarchy.staffScope(user);
    const qb = this.users
      .createQueryBuilder('u')
      .where(`u.roles ~ '(^|,)(SUPER_ADMIN|ADMIN|EMPLOYEE|AGENT)(,|$)'`)
      .andWhere('u.isActive = true');
    if (!scope.all) qb.andWhere('u.id IN (:...ids)', { ids: scope.ids.length ? scope.ids : [user.id] });
    const list = await qb.orderBy('u.fullName', 'ASC', 'NULLS LAST').getMany();
    return list.map((u) => ({ id: u.id, name: u.fullName ?? u.email ?? u.mobile ?? u.id, role: toTmsRole(u.roles) }));
  }

  /**
   * Every figure below comes from the tickets the caller may see, narrowed to one person when asked.
   * Always narrow further with andWhere: a plain where() would throw the restriction away.
   */
  private async visible(user: AuthUser, ownerId?: string): Promise<SelectQueryBuilder<Ticket>> {
    const qb = this.access.restrictToView(this.tickets.createQueryBuilder('t'), 't', await this.access.scopeFor(user));
    // Unfinished drafts are not work items yet: the list leaves them out, so every figure here does too.
    qb.andWhere('t.isDraft = false');
    return ownerId ? this.access.ownedBy(qb, 't', ownerId) : qb;
  }

  /**
   * An Askus Partner's month: what they were expected to bring in, what they have brought in so far from the work items they
   * created or referred that were closed this month, and what they have earned. A freelancer has no target.
   */
  async getPartnerPerformance(user: AuthUser, userId?: string) {
    const ownerId = (await this.owner(user, userId)) ?? user.id;
    const partner = await this.users.findOne({ where: { id: ownerId } });
    if (!partner) throw new ForbiddenException('That person was not found.');
    const month = monthOf(istDay());
    const closed = await this.tickets.createQueryBuilder('t')
      .where('t.status = :closed', { closed: 'Closed' })
      .andWhere('t.isDraft = false')
      .andWhere('t.closedAt >= :from AND t.closedAt < :to', { from: month.start, to: month.end })
      .andWhere('(t.createdById = :id OR t.referredById = :id)', { id: ownerId })
      .andWhere("t.ticketType IN ('Insurance', 'Loans')")
      .getMany();
    const loanIds = closed.filter((t) => t.ticketType === 'Loans').map((t) => t.id);
    const loans = loanIds.length ? await this.tickets.manager.getRepository(LoanDetails).find({ where: { ticketId: In(loanIds) } }) : [];
    const loanOf = new Map(loans.map((l) => [l.ticketId, l]));
    const items: BusinessItem[] = [];
    for (const t of closed) {
      const commission = t.referredById === ownerId ? Number(t.newPolicy?.referralCommission ?? 0) : 0;
      if (t.ticketType === 'Insurance') items.push({ segment: 'motor', amount: Number(t.newPolicy?.netPremium ?? t.policy?.netPremium ?? 0), commission });
      else {
        const l = loanOf.get(t.id);
        const segment = l ? loanSegment(l.loanType) : null;
        if (l && segment) items.push({ segment, amount: Number(l.amount ?? 0), commission });
      }
    }
    const category: PartnerCategory = partner.partnerCategory === 'EXPERIENCED' ? 'EXPERIENCED' : 'FREELANCER';
    const perf = computePerformance({ category, experienceYears: partner.experienceYears }, items);
    return {
      partner: { id: partner.id, name: partner.fullName ?? partner.email ?? partner.mobile ?? partner.id, code: partner.userCode, experienceYears: partner.experienceYears },
      month: month.label, daysLeft: month.daysLeft, daysInMonth: month.daysInMonth, closedItems: closed.length,
      ...perf,
    };
  }

  /**
   * Payments by person: collected in the chosen month (IST, 1st to last day) and still pending now. A Super Admin
   * sees everyone, an Admin their team, anyone else only themselves.
   */
  async getCollections(user: AuthUser, month?: string, userId?: string) {
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Month must look like 2026-12.');
    const ownerId = await this.owner(user, userId);
    const scope = await this.hierarchy.staffScope(user);
    const allowed = ownerId ? [ownerId] : scope.all ? null : scope.ids.length ? scope.ids : [user.id];
    const { start, end, label } = monthOf(month ? `${month}-01` : istDay());

    const changes = await this.tickets.manager.getRepository(TicketHistory).find({
      where: { fieldChanged: 'collected amount', changedAt: And(MoreThanOrEqual(start), LessThan(end)) },
      order: { changedAt: 'DESC' },
    });
    const qb = this.tickets.createQueryBuilder('t')
      // Only what the report reads: a work item carries large JSON that has no place here.
      .select(['t.id', 't.ticketNumber', 't.customerName', 't.ticketType', 't.status', 't.createdById', 't.assignedToId', 't.payment', 't.newPolicy'])
      .where('t.isDraft = false')
      .andWhere('t.ticketType IN (:...types)', { types: PAYMENT_COLLECTION_TYPES });
    // Open work (it may still be owed) and anything that took money this month.
    const paidIds = [...new Set(changes.map((c) => c.ticketId))];
    qb.andWhere(paidIds.length ? '(t.status != :closed OR t.id IN (:...paidIds))' : 't.status != :closed', { closed: 'Closed', paidIds });
    const tickets = (await qb.getMany()).filter((t) => !allowed || allowed.includes(collectorOf(t) ?? ''));

    const ids = [...new Set(tickets.map(collectorOf).filter((id): id is string => !!id))];
    const users = ids.length ? await this.users.find({ where: { id: In(ids) } }) : [];
    const names = new Map(users.map((u) => [u.id, u.fullName ?? u.email ?? u.mobile ?? u.id]));
    return { month: label, ...summariseCollections(changes, tickets, names) };
  }

  async getKPIs(user: AuthUser, userId?: string) {
    const ownerId = await this.owner(user, userId);
    const base = () => this.visible(user, ownerId);
    const today = istDay();
    const in30 = plusDays(today, 30);
    const weekAgo = new Date(Date.now() - 7 * DAY_MS);

    // Only insurance work records a premium payment; the amount on other work is a budget, not money to collect.
    const sumPayments = async (statuses: string[]) =>
      (await base())
        .select(`COALESCE(SUM((t.payment ->> 'amount')::numeric), 0)`, 'total')
        .andWhere(`t.ticketType = 'Insurance' AND t.payment ->> 'paymentStatus' IN (:...statuses)`, { statuses })
        .getRawOne<{ total: string }>();
    // Daily Activity has its own tab and count; the overall work item figures leave it out, like the All Work Items list.
    const workItems = async () => (await base()).andWhere(`t.ticketType != 'DailyActivity'`);
    const policies = async () => (await base()).andWhere(LIVE_POLICY).andWhere(`t.ticketType = 'Insurance'`);

    const [total, open, newThisWeek, expiring, expired, byType, paid, pending] = await Promise.all([
      (await workItems()).getCount(),
      (await workItems()).andWhere('t.status IN (:...s)', { s: OPEN_STATES }).getCount(),
      (await workItems()).andWhere('t.createdAt >= :weekAgo', { weekAgo }).getCount(),
      (await policies()).andWhere(`${EXPIRY} >= :today AND ${EXPIRY} <= :in30`, { today, in30 }).getCount(),
      (await policies()).andWhere(`${EXPIRY} < :today`, { today }).getCount(),
      // Every ticket of that type, open or closed — matches what the Work Items tab for that type shows.
      (await base()).select('t.ticketType', 'type').addSelect('COUNT(*)', 'count').groupBy('t.ticketType').getRawMany<{ type: string; count: string }>(),
      sumPayments(['Paid']),
      sumPayments(['Pending', 'Partial']),
    ]);

    const count = (type: string) => Number(byType.find((r) => r.type === type)?.count ?? 0);
    return {
      totalTickets: total,
      openTickets: open,
      newThisWeek,
      expiringIn30Days: expiring,
      expiredPolicies: expired,
      premiumCollected: Number(paid?.total ?? 0),
      pendingPayments: Number(pending?.total ?? 0),
      insuranceTickets: count('Insurance'),
      o2TaxiTickets: count('O2Taxi'),
      generalTickets: count('General'),
      dailyActivityTickets: count('DailyActivity'),
      supportTickets: count('Support'),
      loansTickets: count('Loans'),
      paymentTickets: count('Payment'),
      officeTickets: count('Office'),
      otherTickets: count('Other'),
    };
  }

  /** Insurance policies nobody has renewed that expire within `days`, or have already expired. */
  async getExpiryAlerts(user: AuthUser, days: number, userId?: string) {
    const ownerId = await this.owner(user, userId);
    const cutoff = plusDays(istDay(), days);
    const rows = await (await this.visible(user, ownerId))
      .andWhere(LIVE_POLICY)
      .andWhere(`t.ticketType = 'Insurance' AND ${EXPIRY} <= :cutoff`, { cutoff })
      .addSelect(EXPIRY, 'policy_expiry').orderBy('policy_expiry', 'ASC')
      .limit(20)
      .getMany();
    if (!rows.length) return [];
    const details = await this.tickets.manager.getRepository(InsuranceDetails).find({ where: { ticketId: In(rows.map((r) => r.id)) }, select: { ticketId: true, vehicleType: true } });
    const types = new Map(details.map((d) => [d.ticketId, d.vehicleType]));
    return rows.map((r) => ({ ...forPartner(r, user), vehicleType: types.get(r.id) ?? null }));
  }

  /** Work items created in each of the last six months, including the months with none. */
  async getMonthly(user: AuthUser, userId?: string) {
    const ownerId = await this.owner(user, userId);
    const [year, month] = istDay().split('-').map(Number);
    const keys = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(year, month - 6 + i, 1)).toISOString().slice(0, 7));
    const inIst = `to_char(t.createdAt AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')`;

    const rows = await (await this.visible(user, ownerId))
      .select(inIst, 'month')
      .addSelect('COUNT(*)', 'tickets')
      .addSelect(`COALESCE(SUM((t.policy ->> 'totalPremium')::numeric), 0)`, 'premium')
      .andWhere(`${inIst} >= :from`, { from: keys[0] })
      .groupBy(inIst)
      .getRawMany<{ month: string; tickets: string; premium: string }>();

    return keys.map((k) => {
      const r = rows.find((x) => x.month === k);
      return { month: MONTHS[Number(k.slice(5)) - 1], tickets: Number(r?.tickets ?? 0), premium: Number(r?.premium ?? 0) };
    });
  }
}
