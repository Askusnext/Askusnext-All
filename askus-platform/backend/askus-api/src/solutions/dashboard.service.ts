import { forPartner, isPartnerOnly } from './partner-tickets';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { And, In, LessThan, MoreThanOrEqual, Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from '../common/access';
import { User } from '../identity/identity.entities';
import { InsuranceDetails } from './insurance-details.entities';
import { Ticket } from './solutions.entities';
import { collectorOf, owedOn, summariseCollections } from './collections';
import { referredTo, referrerOf, summariseReferrals } from './referral-commissions';
import { TicketHistory } from './ticketing.entities';
import { PAYMENT_COLLECTION_TYPES } from './payment-balance';
import { StaffHierarchyService } from './staff-hierarchy.service';
import { TicketAccessService } from './ticket-access.service';
import { EXPIRY, LIVE_POLICY } from './ticket-reports.service';
import { toTmsRole } from './users.service';
import { LoanDetails } from './loan-details.entities';
import { computePerformance, monthOf, type PartnerCategory } from './partner-plan';
import { istDate, periodOf } from './period';
import { type MonthClosed, planItem, summarisePeople } from './staff-performance';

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
    return list.map((u) => ({ id: u.id, name: u.fullName ?? u.email ?? u.mobile ?? u.id, role: toTmsRole(u.roles), partnerCategory: toTmsRole(u.roles) === 'Agent' ? u.partnerCategory ?? 'FREELANCER' : null }));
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
    // Business counts for the partner it came through; one they created counts for them unless it is another partner's referral.
    const theirs = () => this.tickets.createQueryBuilder('t').where('t.isDraft = false')
      .andWhere(`(${referredTo('t', 'id')} OR (t.createdById = :id AND t.referredById IS NULL))`, { id: ownerId, idText: ownerId });
    const openItems = await theirs().andWhere(`t.status NOT IN ('Closed', 'Lost')`).getCount();
    const closed = await theirs()
      .andWhere('t.status = :closed', { closed: 'Closed' })
      .andWhere('t.closedAt >= :from AND t.closedAt < :to', { from: month.start, to: month.end })
      .getMany();
    const loanIds = closed.filter((t) => t.ticketType === 'Loans').map((t) => t.id);
    const loans = loanIds.length ? await this.tickets.manager.getRepository(LoanDetails).find({ where: { ticketId: In(loanIds) } }) : [];
    const loanOf = new Map(loans.map((l) => [l.ticketId, l]));
    const items = closed.map((t) => planItem(t, ownerId, loanOf.get(t.id)));
    const category: PartnerCategory = partner.partnerCategory === 'EXPERIENCED' ? 'EXPERIENCED' : 'FREELANCER';
    const perf = computePerformance({ category, experienceYears: partner.experienceYears }, items);
    return {
      partner: { id: partner.id, name: partner.fullName ?? partner.email ?? partner.mobile ?? partner.id, code: partner.userCode, experienceYears: partner.experienceYears },
      month: month.label, daysLeft: month.daysLeft, daysInMonth: month.daysInMonth, closedItems: closed.length, openItems,
      ...perf,
    };
  }

  /**
   * What each Employee, Askus Partner and freelancer did in a month or between two dates. A Super Admin sees everyone, an Admin their team. It
   * leaves out what Askus earns on the work, which is for the Super Admin alone.
   */
  async getStaffPerformance(user: AuthUser, asked?: string) {
    const { start, end, key, months } = periodOf(asked);
    const scope = await this.hierarchy.staffScope(user);
    const staff = this.users.createQueryBuilder('u').where(`u.roles ~ '(^|,)(EMPLOYEE|AGENT)(,|$)'`).andWhere('u.isActive = true');
    if (!scope.all) staff.andWhere('u.id IN (:...ids)', { ids: scope.ids.length ? scope.ids : [user.id] });
    const people = (await staff.getMany()).flatMap((u) => {
      const role = toTmsRole(u.roles);
      if (role !== 'Employee' && role !== 'Agent') return [];
      const group = role === 'Employee' ? 'Employee' as const : u.partnerCategory === 'EXPERIENCED' ? 'Partner' as const : 'Freelancer' as const;
      return [{ id: u.id, name: u.fullName ?? u.email ?? u.mobile ?? u.id, code: u.userCode, group, experienceYears: u.experienceYears, joined: istDate(u.createdAt).slice(0, 7) }];
    });
    const owner = ['t.id', 't.createdById', 't.assignedToId', 't.referredById', 't.referredByName', 't.newPolicy'];
    const items = () => this.tickets.createQueryBuilder('t').where('t.isDraft = false');
    const [closed, created, open, collections] = await Promise.all([
      items().select([...owner, 't.ticketNumber', 't.ticketType', 't.customerName', 't.closedAt', 't.policy', 't.cashback', 't.payment', 't.creditCardTicketData'])
        .andWhere(`t.status = 'Closed' AND t.closedAt >= :start AND t.closedAt < :end`, { start, end }).orderBy('t.closedAt', 'DESC').getMany(),
      items().select(['t.id', 't.createdById']).andWhere('t.createdAt >= :start AND t.createdAt < :end', { start, end }).getMany(),
      items().select(owner).andWhere(`t.status NOT IN ('Closed', 'Resolved', 'Lost')`).getMany(),
      this.getCollections(user, key),
    ]);
    const loanIds = closed.filter((t) => t.ticketType === 'Loans').map((t) => t.id);
    const loans = new Map((loanIds.length ? await this.tickets.manager.getRepository(LoanDetails).find({ where: { ticketId: In(loanIds) } }) : []).map((l) => [l.ticketId, l]));
    const done = closed.map((t): MonthClosed => Object.assign(t, { loanType: loans.get(t.id)?.loanType, loanAmount: loans.get(t.id)?.amount }));
    return { month: key, people: summarisePeople(people, months.filter((m) => m <= istDay().slice(0, 7)), done, created, open, new Map(collections.people.map((p) => [p.id, p.achieved]))) };
  }

  /**
   * Payments by person: collected in the chosen month or dates (IST) and still pending now. A Super Admin
   * sees everyone, an Admin their team, anyone else only themselves.
   */
  async getCollections(user: AuthUser, asked?: string, userId?: string) {
    const ownerId = await this.owner(user, userId);
    const scope = await this.hierarchy.staffScope(user);
    const allowed = ownerId ? [ownerId] : scope.all ? null : scope.ids.length ? scope.ids : [user.id];
    const { start, end, key } = periodOf(asked);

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
    qb.andWhere(paidIds.length ? '(t.status NOT IN (:...ended) OR t.id IN (:...paidIds))' : 't.status NOT IN (:...ended)', { ended: ['Closed', 'Lost'], paidIds });
    const tickets = (await qb.getMany()).filter((t) => !allowed || allowed.includes(collectorOf(t) ?? ''));

    const ids = [...new Set(tickets.map(collectorOf).filter((id): id is string => !!id))];
    const users = ids.length ? await this.users.find({ where: { id: In(ids) } }) : [];
    const names = new Map(users.map((u) => [u.id, u.fullName ?? u.email ?? u.mobile ?? u.id]));
    return { month: key, ...summariseCollections(changes, tickets, names) };
  }

  /**
   * Referral commissions paid and pending, partner by partner. A Super Admin sees every partner, an Admin those in their
   * team, and a partner only themselves (with the amounts Askus has entered, never an estimate).
   */
  async getReferralCommissions(user: AuthUser, asked?: string) {
    const period = asked ? periodOf(asked) : undefined;
    const scope = await this.hierarchy.staffScope(user);
    const tickets = await this.tickets.createQueryBuilder('t')
      .select(['t.id', 't.ticketNumber', 't.ticketType', 't.status', 't.customerName', 't.vehicleRegNo', 't.createdAt', 't.referredById', 't.referredByName', 't.newPolicy', 't.cashback', 't.resolvedAt', 't.closedAt'])
      .where('t.isDraft = false')
      // Nothing is owed for a customer who did not go ahead.
      .andWhere(`t.status <> 'Lost'`)
      .andWhere(`(t.referredById IS NOT NULL OR t.newPolicy ->> 'isReferral' = 'true')`)
      .orderBy('t.createdAt', 'DESC')
      .getMany();
    const mine = scope.all ? tickets : tickets.filter((t) => scope.ids.includes(referrerOf(t)?.id ?? ''));
    return summariseReferrals(mine, { period, estimates: !isPartnerOnly(user) });
  }

  async getKPIs(user: AuthUser, userId?: string) {
    const ownerId = await this.owner(user, userId);
    const base = () => this.visible(user, ownerId);
    const today = istDay();
    const in30 = plusDays(today, 30);
    const weekAgo = new Date(Date.now() - 7 * DAY_MS);

    // Only insurance work records a premium payment; the amount on other work is a budget, not money to collect.
    const insurance = async () => (await base()).andWhere(`t.ticketType IN ('Insurance', 'NewInsurance')`);
    // Every rupee that came in, part payments too. Work closed before receipts were kept has only its amount, marked Paid.
    const collected = async () => (await insurance()).select(`COALESCE(SUM(CASE
        WHEN (t.payment ->> 'collectedAmount')::numeric > 0 THEN (t.payment ->> 'collectedAmount')::numeric
        WHEN t.status = 'Closed' AND t.payment ->> 'paymentStatus' = 'Paid' THEN (t.payment ->> 'amount')::numeric
        ELSE 0 END), 0)`, 'total').getRawOne<{ total: string }>();
    // The same sum as the Collections page: what is left to pay on work still going on.
    const owed = async () => (await (await insurance()).select(['t.id', 't.ticketType', 't.status', 't.payment', 't.newPolicy'])
      .andWhere(`t.status NOT IN ('Closed', 'Lost')`).getMany()).reduce((sum, t) => sum + Math.round(owedOn(t) * 100), 0) / 100;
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
      collected(),
      owed(),
    ]);

    const count = (type: string) => Number(byType.find((r) => r.type === type)?.count ?? 0);
    return {
      totalTickets: total,
      openTickets: open,
      newThisWeek,
      expiringIn30Days: expiring,
      expiredPolicies: expired,
      premiumCollected: Number(paid?.total ?? 0),
      pendingPayments: pending,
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
