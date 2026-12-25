import type { NewPolicy } from './newPolicy';
import type { TicketPayment } from '../types';

/**
 * What the customer still owes: total (the issued premium for insurance, else the tracked amount)
 * less any cashback, less what has been collected so far.
 */
export function paymentBalance(ticketType: string, payment: Partial<TicketPayment> | null | undefined, newPolicy: NewPolicy | null | undefined) {
  const insurance = ticketType === 'Insurance' || ticketType === 'NewInsurance';
  const total = Number((insurance ? newPolicy?.totalPremium : undefined) ?? payment?.amount ?? 0);
  const cashback = Number((insurance ? (newPolicy?.hasCashback ? newPolicy.cashbackAmount : 0) : payment?.cashbackAmount) ?? 0);
  const collected = Number(payment?.collectedAmount ?? 0);
  // Worked in paise so that 0.1 + 0.2 style rounding never leaves a phantom balance.
  const paise = (n: number) => Math.round(n * 100);
  const net = Math.max(paise(total) - paise(cashback), 0);
  return { total, cashback, netPayable: net / 100, collected, remaining: Math.max(net - paise(collected), 0) / 100 };
}

export const PAYMENT_COLLECTION_TYPES = ['Insurance', 'NewInsurance', 'CCSwipe', 'CCBillPayment'];

/** Why a work item may not be resolved or closed yet: the whole amount has to be in, and confirmed with "Payment collected". Null when it is. */
export function paymentProblem(ticketType: string, payment: Partial<TicketPayment> | null | undefined, newPolicy: NewPolicy | null | undefined, status: 'Resolved' | 'Closed'): string | null {
  if (!PAYMENT_COLLECTION_TYPES.includes(ticketType)) return null;
  const insurance = ticketType === 'Insurance';
  const before = `before ${status === 'Closed' ? 'closing' : 'resolving'} this work item.`;
  const { total, remaining } = paymentBalance(ticketType, payment, newPolicy);
  if (remaining > 0) return `Payment pending: ₹${remaining.toLocaleString('en-IN')} remaining. Collect the full amount ${before}`;
  if (payment?.collected !== true) return `Tick "Payment collected" in ${insurance ? 'New Policy Details' : 'the Payment tab'} ${before}`;
  // Without the premium there is no telling whether everything was collected.
  if (insurance && total <= 0) return `Enter the total premium in New Policy Details ${before}`;
  // For insurance, "Payment collected" with nothing left to pay is itself the record of the payment.
  if (!insurance && Number(payment.amount) > 0 && payment.paymentStatus !== 'Paid') return `Record the payment as Paid ${before}`;
  return null;
}
