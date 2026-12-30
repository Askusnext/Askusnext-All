import type { NewPolicy } from './newPolicy';
import type { PaymentReceipt, TicketPayment } from '../types';

/**
 * What the customer still owes: total (the issued premium for insurance, else the tracked amount)
 * less any cashback and referral commission taken off it, less what has been collected so far.
 */
export function paymentBalance(ticketType: string, payment: Partial<TicketPayment> | null | undefined, newPolicy: NewPolicy | null | undefined) {
  const insurance = ticketType === 'Insurance' || ticketType === 'NewInsurance';
  const total = Number((insurance ? newPolicy?.totalPremium : undefined) ?? payment?.amount ?? 0);
  const cashback = Number((insurance ? (newPolicy?.hasCashback ? newPolicy.cashbackAmount : 0) : payment?.cashbackAmount) ?? 0);
  const collected = Number(payment?.collectedAmount ?? 0);
  // Worked in paise so that 0.1 + 0.2 style rounding never leaves a phantom balance.
  const paise = (n: number) => Math.round(n * 100);
  // Cashback sent to the customer afterwards does not lower what they pay; taking it off as well would give it twice.
  const discount = insurance && newPolicy?.cashbackGiven === 'sent' ? 0 : cashback;
  // The partner's share only when it was kept back from the customer's payment; it comes out of our commission, not the premium.
  const referral = insurance && newPolicy?.isReferral && newPolicy.referralGiven === 'discount' ? Number(newPolicy.referralCommission ?? 0) : 0;
  const net = Math.max(paise(total) - paise(discount) - paise(referral), 0);
  return { total, cashback, referral, netPayable: net / 100, collected, remaining: Math.max(net - paise(collected), 0) / 100 };
}

/** The amounts received. A total entered before receipts were listed counts as one receipt. */
export const receiptsOf = (payment: Partial<TicketPayment> | null | undefined): PaymentReceipt[] =>
  payment?.receipts ?? (Number(payment?.collectedAmount) > 0 ? [{ id: 'opening', amount: Number(payment!.collectedAmount), byName: 'Entered earlier' }] : []);

/** Money an employee put in that the customer has not yet given back to them. */
const owedToStaff = (ticketType: string, p: NewPolicy | null | undefined) => ticketType === 'Insurance' && !!p?.paidByStaff && !p.staffRepaid;

/** "Payment collected" is ticked and still true. The amounts are then fixed until it is unticked. */
export const isSettled = (ticketType: string, payment: Partial<TicketPayment> | null | undefined, newPolicy: NewPolicy | null | undefined) =>
  payment?.collected === true && !owedToStaff(ticketType, newPolicy) && paymentBalance(ticketType, payment, newPolicy).remaining <= 0;

export const PAYMENT_COLLECTION_TYPES = ['Insurance', 'NewInsurance', 'CCSwipe', 'CCBillPayment'];

/** Why a work item may not be resolved or closed yet: the whole amount has to be in, and confirmed with "Payment collected". Null when it is. */
export function paymentProblem(ticketType: string, payment: Partial<TicketPayment> | null | undefined, newPolicy: NewPolicy | null | undefined, status: 'Resolved' | 'Closed'): string | null {
  if (!PAYMENT_COLLECTION_TYPES.includes(ticketType)) return null;
  const insurance = ticketType === 'Insurance';
  const before = `before ${status === 'Closed' ? 'closing' : 'resolving'} this work item.`;
  // Money an employee put in is still owed to them, whatever was ticked before.
  if (owedToStaff(ticketType, newPolicy)) return `An Askus employee paid this for the customer. Collect the money from the customer ${before}`;
  const { total, remaining } = paymentBalance(ticketType, payment, newPolicy);
  if (remaining > 0) return `Payment pending: ₹${remaining.toLocaleString('en-IN')} remaining. Collect the full amount ${before}`;
  if (payment?.collected !== true) return `Tick "Payment collected" in ${insurance ? 'New Policy Details' : 'the Payment tab'} ${before}`;
  // Without the premium there is no telling whether everything was collected.
  if (insurance && total <= 0) return `Enter the total premium in New Policy Details ${before}`;
  // For insurance, "Payment collected" with nothing left to pay is itself the record of the payment.
  if (!insurance && Number(payment.amount) > 0 && payment.paymentStatus !== 'Paid') return `Record the payment as Paid ${before}`;
  return null;
}
