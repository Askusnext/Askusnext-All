import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from '../common/access';
import { CounterService } from './counter.service';
import { lockInsuranceVehicles, plainVehicleNo } from './insurance-duplicates';
import { Priority, Ticket, TicketType } from './solutions.entities';
import { TicketAccessService } from './ticket-access.service';
import { TicketHistory } from './ticketing.entities';
import { type Period, periodOf } from './period';
import { policyExpiry, policyExpirySql } from './policy-expiry';
import { User } from '../identity/identity.entities';
import { workItemsXlsx } from './work-items-export';
import { staffWorkRecords, staffWorkXlsx } from './staff-work-export';
import { isAdmin } from '../activity/activity.service';

const DAY_MS = 86_400_000;
const istDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const plusDays = (day: string, n: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);

/** The API's category names for the ticket types. */
export const CATEGORY_KEY: Record<TicketType, string> = {
  Insurance: 'insurance', O2Taxi: 'taxi', General: 'general', DailyActivity: 'daily_activity', Support: 'support',
  Payment: 'payment', Office: 'office', Other: 'other', Loans: 'loans', NewInsurance: 'new_insurance',
  CCBillPayment: 'cc_bill_payment', CCSwipe: 'cc_swipe',
};
const CATEGORIES = Object.keys(CATEGORY_KEY) as TicketType[];
const OPEN_STATES = ['Open', 'InProgress', 'AwaitingResponse', 'Reopened'];

/** Renewals open this many days before a policy expires (override with RENEWAL_WINDOW_DAYS). */
const windowDays = () => Math.min(120, Math.max(1, parseInt(process.env.RENEWAL_WINDOW_DAYS ?? '30', 10) || 30));

/** The date a policy runs out, for the row `t` of the queries below. */
export const EXPIRY = policyExpirySql('t');

/**
 * A policy that still needs attention: an insurance ticket with an expiry date that nobody has renewed yet (no other
 * ticket for the same vehicle carries a later expiry). A renewal ticket starts out with a copy of the old policy, so it
 * only counts as a policy of its own once staff have entered the new expiry date. Counters, the Renewals list and the
 * auto-renewal job all use this one definition, so they always agree. A customer who was marked Lost needs none.
 */
export const LIVE_POLICY = `t.policy IS NOT NULL
  AND (t.renewal_of_id IS NULL OR ${EXPIRY} <> t.renewal_for)
  AND ${EXPIRY} <> '' AND COALESCE(t.policy ->> 'insuranceStatus', '') <> 'Cancelled'
  AND NOT EXISTS (SELECT 1 FROM solutions.tickets t2 WHERE t2.deleted_at IS NULL AND t2.id <> t.id AND t2.vehicle_reg_no = t.vehicle_reg_no
                  AND t2.vehicle_reg_no IS NOT NULL AND ${policyExpirySql('t2')} > ${EXPIRY})
  AND t.status <> 'Lost'
  AND NOT EXISTS (SELECT 1 FROM solutions.tickets l WHERE l.deleted_at IS NULL AND l.is_draft = false AND l.ticket_type = 'Insurance' AND l.status = 'Lost'
                  AND l.vehicle_reg_no IS NOT NULL AND l.vehicle_reg_no = t.vehicle_reg_no AND l.created_at > t.created_at)`;

/** Someone is already working on insurance for this vehicle, so a renewal ticket would be a second one for the same job. */
const BEING_WORKED_ON = `EXISTS (SELECT 1 FROM solutions.tickets o WHERE o.deleted_at IS NULL AND o.id <> t.id AND o.is_draft = false
  AND o.ticket_type = 'Insurance' AND o.status IN ('Open','InProgress','AwaitingResponse','Reopened')
  AND ${plainVehicleNo('o.vehicle_reg_no')} = ${plainVehicleNo('t.vehicle_reg_no')})`;

@Injectable()
export class TicketReportsService implements OnModuleInit {
  private readonly logger = new Logger('Renewals');

  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    private readonly access: TicketAccessService,
    private readonly counter: CounterService,
  ) {}

  onModuleInit() {
    const run = () => this.generateRenewals().then((r) => r.created && this.logger.log(`Opened ${r.created} renewal ticket(s)`)).catch((e) => this.logger.warn(`Renewal pass failed: ${(e as Error).message}`));
    setTimeout(run, 120_000).unref();
    setInterval(run, 6 * 60 * 60_000).unref();
  }

  /** Always narrow further with andWhere: a plain where() would throw this restriction away. */
  private async visible(user: AuthUser, ownerId?: string): Promise<SelectQueryBuilder<Ticket>> {
    const qb = this.access.restrictToView(this.tickets.createQueryBuilder('t'), 't', await this.access.scopeFor(user));
    // Unfinished drafts are not work items yet: the list leaves them out, so every figure here does too.
    qb.andWhere('t.isDraft = false');
    return ownerId ? this.access.ownedBy(qb, 't', ownerId) : qb;
  }

  // ───────────────────────── dashboard counters ─────────────────────────

  /**
   * Per category: total (every ticket of that type, open or closed — what the Work Items tab for it shows),
   * queue (open or reopened and not yet picked up), open (anything still in progress), and, for insurance,
   * policies expiring within 30 days and already expired. `total` is shown alongside the others so a category
   * that is all resolved doesn't look empty just because queue/open are zero.
   */
  async counters(user: AuthUser, ownerId?: string) {
    const today = istDay();
    const in30 = plusDays(today, 30);
    const base = () => this.visible(user, ownerId);
    const [all, queue, open, expiring, expired] = await Promise.all([
      (await base()).select('t.ticketType', 'type').addSelect('COUNT(*)', 'n').groupBy('t.ticketType').getRawMany<{ type: TicketType; n: string }>(),
      (await base()).select('t.ticketType', 'type').addSelect('COUNT(*)', 'n').andWhere(`t.status IN ('Open','Reopened') AND t.assignedToId IS NULL`).groupBy('t.ticketType').getRawMany<{ type: TicketType; n: string }>(),
      (await base()).select('t.ticketType', 'type').addSelect('COUNT(*)', 'n').andWhere('t.status IN (:...open)', { open: OPEN_STATES }).groupBy('t.ticketType').getRawMany<{ type: TicketType; n: string }>(),
      (await base()).andWhere(LIVE_POLICY).andWhere(`t.ticketType = 'Insurance' AND ${EXPIRY} >= :today AND ${EXPIRY} <= :in30`, { today, in30 }).getCount(),
      (await base()).andWhere(LIVE_POLICY).andWhere(`t.ticketType = 'Insurance' AND ${EXPIRY} < :today`, { today }).getCount(),
    ]);
    const n = (rows: { type: TicketType; n: string }[], c: TicketType) => Number(rows.find((r) => r.type === c)?.n ?? 0);
    const categories = CATEGORIES.map((c) => ({
      category: CATEGORY_KEY[c], ticketType: c, total: n(all, c), queue: n(queue, c), open: n(open, c),
      expiring: c === 'Insurance' ? expiring : 0, expired: c === 'Insurance' ? expired : 0,
    }));
    const sum = (k: 'total' | 'queue' | 'open' | 'expiring' | 'expired') => categories.filter((c) => c.ticketType !== 'DailyActivity').reduce((a, c) => a + c[k], 0);
    return { asOf: today, categories, totals: { total: sum('total'), queue: sum('queue'), open: sum('open'), expiring: sum('expiring'), expired: sum('expired') } };
  }

  // ───────────────────────── analytics ─────────────────────────

  async ticketVolume(user: AuthUser, { start: from, end: to, months: keys }: Period) {
    const [vol, res] = await Promise.all([
      (await this.visible(user)).select(`to_char(t.createdAt AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')`, 'm').addSelect('t.ticketType', 'type').addSelect('COUNT(*)', 'n')
        .andWhere('t.createdAt >= :from AND t.createdAt < :to', { from, to }).groupBy('m').addGroupBy('t.ticketType').getRawMany<{ m: string; type: TicketType; n: string }>(),
      (await this.visible(user)).select('t.ticketType', 'type').addSelect('COUNT(*)', 'n')
        .addSelect('AVG(EXTRACT(EPOCH FROM (t.resolvedAt - t.createdAt)) / 3600)', 'hours')
        .andWhere('t.resolvedAt IS NOT NULL AND t.createdAt >= :from AND t.createdAt < :to', { from, to }).groupBy('t.ticketType').getRawMany<{ type: TicketType; n: string; hours: string }>(),
    ]);
    const label = (k: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(new Date(`${k}-01T00:00:00Z`));
    const byCategory = new Map<string, number>();
    const rows = keys.map((k) => {
      const mine = vol.filter((v) => v.m === k);
      for (const v of mine) byCategory.set(CATEGORY_KEY[v.type], (byCategory.get(CATEGORY_KEY[v.type]) ?? 0) + Number(v.n));
      return { month: k, label: label(k), total: mine.reduce((a, v) => a + Number(v.n), 0), byCategory: Object.fromEntries(mine.map((v) => [CATEGORY_KEY[v.type], Number(v.n)])) };
    });
    const resolvedCount = res.reduce((a, r) => a + Number(r.n), 0);
    const avgHours = resolvedCount ? res.reduce((a, r) => a + Number(r.hours) * Number(r.n), 0) / resolvedCount : null;
    return {
      months: rows,
      categoryBreakdown: [...byCategory].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
      resolution: {
        resolvedCount, avgHours: avgHours === null ? null : Math.round(avgHours * 10) / 10,
        byCategory: res.map((r) => ({ category: CATEGORY_KEY[r.type], resolvedCount: Number(r.n), avgHours: Math.round(Number(r.hours) * 10) / 10 })),
      },
    };
  }

  // ───────────────────────── renewals ─────────────────────────

  /** The work items created in a month or other period (India time), as an Excel workbook. */
  async monthlyWorkbook(user: AuthUser, month: string): Promise<Buffer> {
    const { start: from, end: to } = periodOf(month);
    const tickets = await (await this.visible(user))
      .andWhere('t.createdAt >= :from AND t.createdAt < :to', { from, to }).orderBy('t.createdAt', 'ASC').getMany();
    const ids = [...new Set(tickets.map((t) => t.createdById).filter((id): id is string => !!id))];
    const people = ids.length ? await this.tickets.manager.getRepository(User).find({ where: { id: In(ids) }, select: { id: true, fullName: true } }) : [];
    return workItemsXlsx(month, tickets, new Map(people.map((p) => [p.id, p.fullName ?? ''])));
  }

  /** What people did in a month or other period, as an Excel workbook: everyone for an Admin or Super Admin (as in Activity), otherwise only oneself. */
  async staffWorkbook(user: AuthUser, month: string): Promise<Buffer> {
    return staffWorkXlsx(month, await staffWorkRecords(this.tickets.manager, month, isAdmin(user) ? undefined : user.id));
  }

  /** Policies expiring within `days` (default 30) and those already expired, each with its renewal ticket if one exists. */
  async upcomingRenewals(user: AuthUser, days = 30) {
    const today = istDay();
    const until = plusDays(today, Math.min(365, Math.max(1, days)));
    const rows = await (await this.visible(user))
      .andWhere(LIVE_POLICY).andWhere(`t.ticketType = 'Insurance' AND ${EXPIRY} <= :until`, { until })
      .addSelect(EXPIRY, 'policy_expiry').orderBy('policy_expiry', 'ASC').limit(300).getMany();
    const reg = rows.map((r) => r.vehicleRegNo).filter((x): x is string => !!x);
    const renewals = reg.length ? await this.tickets.createQueryBuilder('r').where('r.renewalOfId IS NOT NULL AND r.vehicleRegNo IN (:...reg)', { reg }).getMany() : [];
    const out = rows.map((t) => {
      const expiry = policyExpiry(t);
      const daysLeft = Math.round((new Date(`${expiry}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / DAY_MS);
      const renewal = renewals.find((r) => r.vehicleRegNo === t.vehicleRegNo && r.renewalFor === expiry);
      return {
        ticketId: t.id, ticketNumber: t.ticketNumber, customerName: t.customerName, customerMobile: t.customerMobile,
        vehicleRegNo: t.vehicleRegNo, insurer: t.policy!.insurer, expiryDate: expiry, daysLeft, state: daysLeft < 0 ? 'expired' as const : 'expiring' as const,
        renewalTicket: renewal ? { id: renewal.id, ticketNumber: renewal.ticketNumber, status: renewal.status } : null,
      };
    });
    return { asOf: today, windowDays: days, expiring: out.filter((r) => r.state === 'expiring'), expired: out.filter((r) => r.state === 'expired') };
  }

  /**
   * Opens a renewal ticket for every finished policy that is inside the renewal window and has none yet.
   * A vehicle someone already has an open insurance work item for is skipped. One per vehicle per expiry date, so running it again (or from several servers) does not duplicate.
   */
  async generateRenewals(): Promise<{ created: number; tickets: string[] }> {
    const today = istDay();
    const limit = plusDays(today, windowDays());
    const due = await this.tickets.createQueryBuilder('t')
      .where(LIVE_POLICY).andWhere(`t.ticketType = 'Insurance' AND t.status IN ('Resolved','Closed') AND t.vehicleRegNo IS NOT NULL AND t.policy ->> 'expiryDate' <= :limit`, { limit })
      .andWhere(`NOT EXISTS (SELECT 1 FROM solutions.tickets r WHERE r.deleted_at IS NULL AND r.renewal_for = (t.policy ->> 'expiryDate') AND r.vehicle_reg_no = t.vehicle_reg_no AND r.renewal_of_id IS NOT NULL)`)
      .andWhere(`NOT ${BEING_WORKED_ON}`)
      .orderBy(`t.policy ->> 'expiryDate'`, 'ASC').limit(200).getMany();

    const made: string[] = [];
    for (const src of due) {
      const expiry = src.policy!.expiryDate;
      const left = Math.round((new Date(`${expiry}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / DAY_MS);
      const priority: Priority = left <= 7 ? 'Critical' : left <= 15 ? 'High' : 'Medium';
      const ticketNumber = await this.counter.nextTicketNumber();
      const opened = await this.tickets.manager.transaction(async (m) => {
        // Looked at again with others held back: staff, or this job on another server, may have opened one just now.
        await lockInsuranceVehicles(m);
        if (await m.getRepository(Ticket).createQueryBuilder('t').where('t.id = :id', { id: src.id }).andWhere(BEING_WORKED_ON).getCount()) return false;
        const saved = await m.getRepository(Ticket).save(m.getRepository(Ticket).create({
          ticketNumber, title: `Renewal due: ${src.vehicleRegNo} (${src.policy!.insurer || 'policy'}) ${left < 0 ? `expired ${expiry}` : `expires ${expiry}`}`,
          status: 'Open', priority, ticketType: 'Insurance', dueDate: new Date(`${expiry}T00:00:00+05:30`),
          customerId: src.customerId, customerName: src.customerName, customerMobile: src.customerMobile,
          vehicleId: src.vehicleId, vehicleRegNo: src.vehicleRegNo, vehicleName: src.vehicleName,
          policy: { ...src.policy! }, createdById: null, renewalOfId: src.id, renewalFor: expiry,
        }));
        await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
          ticketId: saved.id, changedById: null, changedByName: 'System (renewals)', fieldChanged: 'created', oldValue: null, newValue: `${ticketNumber} — renewal of ${src.ticketNumber}`,
        }));
        return true;
      });
      if (opened) made.push(ticketNumber);
    }
    return { created: made.length, tickets: made };
  }
}
