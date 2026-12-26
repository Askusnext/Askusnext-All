import { collectorOf } from './collections';
import { type ClosedItem, performanceItem } from './company-performance';
import { type BusinessItem, computePerformance, loanSegment, type PartnerCategory } from './partner-plan';
import { referralAmount, referrerOf } from './referral-commissions';
import { istDate } from './period';
import type { Ticket } from './solutions.entities';

export type PerformanceGroup = 'Employee' | 'Partner' | 'Freelancer';
export interface PerformancePerson { id: string; name: string; code: string | null; group: PerformanceGroup; experienceYears: number | null;
  /** The month (YYYY-MM) their account was made: there is no target or basic pay before it. */
  joined: string }
export type MonthClosed = ClosedItem & Pick<Ticket, 'policy'> & { loanType?: string | null };
export type OwnedItem = Pick<Ticket, 'createdById' | 'assignedToId' | 'referredById' | 'referredByName' | 'newPolicy'>;
export interface PersonResult extends PerformancePerson {
  created: number; closed: number; open: number;
  /** Premium, loan and card amounts of the closed work. */
  business: number;
  /** Money collected from customers in the month. Employees only: partners do not collect. */
  collected: number;
  /** Achieved against the monthly targets, added up over the months of the period. Only an Askus Partner has them. */
  targets: { months: number; percent: number; met: number; count: number; products: { label: string; target: number; achieved: number; percent: number }[] } | null;
  /** What Askus owes the partner for the month: commission, or basic pay and incentive. */
  earned: number;
  items: { ticketId: string; ticketNumber: string; customerName: string; type: string; closedAt: Date; business: number }[];
}

/** Whose work it is: the partner it came through or who raised it, for partners; whoever it is assigned to, else who raised it, for employees. */
export const partnerOf = (t: OwnedItem) => referrerOf(t)?.id ?? t.createdById;

/** What a closed work item counts for in a partner's plan. */
export function planItem(t: Pick<MonthClosed, 'ticketType' | 'newPolicy' | 'policy' | 'cashback' | 'referredById' | 'referredByName'>, partnerId: string, loan?: { loanType?: string | null; amount?: number | null } | null): BusinessItem {
  const commission = referrerOf(t)?.id === partnerId ? referralAmount(t) : 0;
  if (t.ticketType === 'Insurance') return { segment: 'motor', amount: Number(t.newPolicy?.netPremium ?? t.policy?.netPremium ?? 0), commission };
  // Work without a product of its own in the plan still earns its commission.
  return { segment: loan?.loanType ? loanSegment(loan.loanType) : null, amount: Number(loan?.amount ?? 0), commission };
}

/** What everyone did in the period, which touches `months` (YYYY-MM). Business only: what Askus earns on the work is never part of it, since Admins see this. */
export function summarisePeople(people: PerformancePerson[], months: string[], closed: MonthClosed[], created: OwnedItem[], open: OwnedItem[], collected: Map<string | null, number>): PersonResult[] {
  return people.map((p) => {
    const partner = p.group !== 'Employee';
    const theirs = (t: OwnedItem) => (partner ? partnerOf(t) : collectorOf(t)) === p.id;
    const mine = closed.filter(theirs);
    const items = mine.map((t) => {
      const i = performanceItem(t);
      return { ticketId: i.ticketId, ticketNumber: i.ticketNumber, customerName: i.customerName, type: i.type, closedAt: i.closedAt, business: i.turnover };
    });
    const category: PartnerCategory = p.group === 'Partner' ? 'EXPERIENCED' : 'FREELANCER';
    const plan = (list: MonthClosed[]) => computePerformance({ category, experienceYears: p.experienceYears }, list.map((t) => planItem(t, p.id, { loanType: t.loanType, amount: t.loanAmount })));
    // Targets, basic pay and incentives go month by month: a very good month does not make up for a poor one in the pay.
    const targeted = p.group === 'Partner' ? months.filter((m) => m >= p.joined) : [];
    const plans = targeted.map((m) => plan(mine.filter((t) => istDate(t.closedAt!).startsWith(m))));
    const products = (plans[0]?.segments ?? []).flatMap((s, i) => {
      if (!s.tracked || !s.target) return [];
      const target = s.target * plans.length;
      const achieved = plans.reduce((n, x) => n + x.segments[i].achieved, 0);
      return [{ label: s.label, target, achieved, percent: Math.min(100, Math.round((achieved / target) * 100)) }];
    });
    const earned = p.group === 'Freelancer' ? plan(mine).earned : plans.reduce((n, x) => n + x.earned, 0);
    return {
      ...p, created: created.filter((t) => t.createdById === p.id).length, closed: mine.length, open: open.filter(theirs).length,
      business: Math.round(items.reduce((n, i) => n + i.business, 0) * 100) / 100, collected: partner ? 0 : collected.get(p.id) ?? 0,
      targets: products.length ? { months: plans.length, percent: Math.round(products.reduce((n, s) => n + s.percent, 0) / products.length), met: products.filter((s) => s.achieved >= s.target).length, count: products.length, products } : null,
      earned, items,
    };
  }).sort((a, b) => b.closed - a.closed || b.business - a.business || a.name.localeCompare(b.name));
}
