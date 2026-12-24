import type { Ticket, TicketType } from '../types';
import { missingNewPolicy, withReferral } from './newPolicy';
import { balanceProblem, paymentBalance } from './paymentBalance';

export const requiresPaymentCollection = (type: TicketType) =>
  ['Insurance', 'NewInsurance', 'CCSwipe', 'CCBillPayment'].includes(type);

export function ticketClosureProblem(ticket: Pick<Ticket, 'ticketType' | 'payment' | 'newPolicy' | 'documents' | 'referredById'>, canClose: boolean): string | null {
  if (!canClose) return 'Only an Admin or Super Admin can close a work item.';
  if (requiresPaymentCollection(ticket.ticketType) && ticket.payment?.collected !== true) {
    return 'Tick "Payment collected" in the Payment tab before closing this work item.';
  }
  if (requiresPaymentCollection(ticket.ticketType)) {
    const { remaining } = paymentBalance(ticket.ticketType, ticket.payment, ticket.newPolicy);
    if (remaining > 0) return balanceProblem(remaining);
  }
  if (['General', 'DailyActivity'].includes(ticket.ticketType)) return null;
  if ((ticket.ticketType === 'Insurance' || Number(ticket.payment?.amount) > 0) && ticket.payment?.paymentStatus !== 'Paid') {
    return 'Record the payment as Paid before closing this work item.';
  }
  if (ticket.ticketType === 'Insurance') {
    const missing = missingNewPolicy(withReferral(ticket.newPolicy, ticket.referredById), ticket.documents);
    if (missing.length) return `Fill in the New Policy Details before closing: ${missing.join(', ')}.`;
  }
  return null;
}
