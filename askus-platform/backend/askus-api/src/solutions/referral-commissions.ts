import type { Period } from './period';
import { noReferralDue } from './new-policy';
import { referralCommission } from './quotation-comparison';
import { istDate } from './renewal-calendar';
import type { Ticket } from './solutions.entities';

export interface ReferralItem {
  ticketId: string; ticketNumber: string; ticketType: string; status: string; customerName: string; vehicleRegNo: string | null; createdAt: Date;
  /** Null while nobody has entered it and it cannot be worked out. */
  amount: number | null;
  /** Worked out from the slab, not entered yet. */
  estimated: boolean;
  paid: boolean; paidOn: string | null; mode: string | null; reference: string | null;
}
export interface ReferralPartner { id: string | null; name: string; total: number; paid: number; pending: number; items: ReferralItem[] }
type Source = Pick<Ticket, 'id' | 'ticketNumber' | 'ticketType' | 'status' | 'customerName' | 'vehicleRegNo' | 'createdAt' | 'referredById' | 'referredByName' | 'newPolicy' | 'cashback'> & Partial<Pick<Ticket, 'resolvedAt' | 'closedAt'>>;

/** Which partner a work item came through: the item's own referral, else the one in its New Policy Details. */
export function referrerOf(t: Partial<Pick<Source, 'referredById' | 'referredByName' | 'newPolicy'>>): { id: string | null; name: string } | null {
  const p = t.newPolicy;
  if (t.referredById) return { id: t.referredById, name: t.referredByName ?? p?.referralPartnerName ?? 'Askus Partner' };
  return p?.isReferral && p.referralPartnerId ? { id: p.referralPartnerId, name: p.referralPartnerName ?? 'Askus Partner' } : null;
}

/** The same rule as a query condition: the work items `alias` that came through the partner in `:param` (and, as text, `:paramText`). */
export const referredTo = (alias: string, param: string) =>
  `(${alias}.referredById = :${param} OR (${alias}.referredById IS NULL AND ${alias}.newPolicy ->> 'isReferral' = 'true' AND ${alias}.newPolicy ->> 'referralPartnerId' = :${param}Text))`;

/** The commission entered for the partner, wherever it was recorded. */
export const referralAmount = (t: Pick<Source, 'newPolicy' | 'cashback'>) => Number(t.newPolicy?.referralCommission || t.cashback?.partnerAmount || 0);

/** What is owed on one work item. Null when it was closed with nothing to pay the partner, or the commission is too small to share. */
function owed(t: Source, estimates: boolean): Pick<ReferralItem, 'amount' | 'estimated' | 'paid' | 'paidOn' | 'mode' | 'reference'> | null {
  const p = t.newPolicy;
  if (p?.referralCommission && p.referralGiven === 'discount') {
    // Kept back from the customer's payment: settled once the work item is finished, which is when all of that money is in.
    const on = ['Resolved', 'Closed'].includes(t.status) ? t.resolvedAt ?? t.closedAt ?? t.createdAt : null;
    return { amount: p.referralCommission, estimated: false, paid: !!on, paidOn: on && istDate(new Date(on)), mode: on && 'Taken off the payment', reference: null };
  }
  if (p?.referralCommission) {
    return { amount: p.referralCommission, estimated: false, paid: !!p.referralPaidOn, paidOn: p.referralPaidOn ?? null, mode: p.referralMode ?? null, reference: p.referralReference ?? null };
  }
  if (p && noReferralDue(p)) return null;
  // Loans, credit card work and older insurance record it on closing.
  if (t.cashback) {
    const pay = t.cashback.partnerPayment;
    if (!t.cashback.partnerAmount) return null;
    return { amount: t.cashback.partnerAmount, estimated: false, paid: !!pay?.paidOn, paidOn: pay?.paidOn ?? null, mode: pay?.mode ?? null, reference: pay?.reference ?? null };
  }
  const estimate = estimates && t.ticketType === 'Insurance' && p?.totalCommission ? referralCommission(p.totalCommission) : null;
  return { amount: estimate, estimated: estimate != null, paid: false, paidOn: null, mode: null, reference: null };
}

/**
 * Referral commissions partner by partner. With a period, only what was paid in it counts as paid; what is
 * pending is always as of today. A partner looking at their own
 * gets no `estimates` (the slab amount where none is entered).
 */
export function summariseReferrals(tickets: Source[], { period, estimates = true }: { period?: Pick<Period, 'from' | 'to'>; estimates?: boolean } = {}) {
  const partners = new Map<string, ReferralPartner>();
  for (const t of tickets) {
    const who = referrerOf(t);
    const due = who && owed(t, estimates);
    if (!who || !due || (due.paid && period && !(due.paidOn && due.paidOn.slice(0, 10) >= period.from && due.paidOn.slice(0, 10) <= period.to))) continue;
    const key = who.id ?? who.name;
    const partner = partners.get(key) ?? { ...who, total: 0, paid: 0, pending: 0, items: [] };
    partners.set(key, partner);
    partner.items.push({ ticketId: t.id, ticketNumber: t.ticketNumber, ticketType: t.ticketType, status: t.status, customerName: t.customerName, vehicleRegNo: t.vehicleRegNo ?? null, createdAt: t.createdAt, ...due });
    partner.total += due.amount ?? 0;
    partner[due.paid ? 'paid' : 'pending'] += due.amount ?? 0;
  }
  const list = [...partners.values()].sort((a, b) => b.pending - a.pending || a.name.localeCompare(b.name));
  const sum = (k: 'total' | 'paid' | 'pending') => list.reduce((n, p) => n + p[k], 0);
  return { total: sum('total'), paid: sum('paid'), pending: sum('pending'), partners: list };
}
