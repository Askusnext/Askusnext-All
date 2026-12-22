import type { Ticket, TicketType } from '../types';
import { missingNewPolicy } from './newPolicy';

export const requiresPaymentCollection = (type: TicketType) =>
  ['Insurance', 'NewInsurance', 'CCSwipe', 'CCBillPayment'].includes(type);

export function ticketClosureProblem(ticket: Pick<Ticket, 'ticketType' | 'payment' | 'newPolicy' | 'documents'>, canClose: boolean): string | null {
  if (!canClose) return 'Only an Admin or Super Admin can close a work item.';
  if (requiresPaymentCollection(ticket.ticketType) && ticket.payment?.collected !== true) {
    return 'Tick "Payment collected" in the Payment tab before closing this work item.';
  }
  if (['General', 'DailyActivity'].includes(ticket.ticketType)) return null;
  if ((ticket.ticketType === 'Insurance' || Number(ticket.payment?.amount) > 0) && ticket.payment?.paymentStatus !== 'Paid') {
    return 'Record the payment as Paid before closing this work item.';
  }
  if (ticket.ticketType === 'Insurance') {
    const missing = missingNewPolicy(ticket.newPolicy, ticket.documents);
    if (missing.length) return `Fill in the New Policy Details before closing: ${missing.join(', ')}.`;
  }
  return null;
}
