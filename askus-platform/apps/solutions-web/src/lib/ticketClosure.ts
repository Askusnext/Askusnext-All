import type { Ticket, TicketType } from '../types';
import { missingNewPolicy, withReferral } from './newPolicy';
import { PAYMENT_COLLECTION_TYPES, paymentProblem } from './paymentBalance';

export const requiresPaymentCollection = (type: TicketType) => PAYMENT_COLLECTION_TYPES.includes(type);

type Checked = Pick<Ticket, 'ticketType' | 'payment' | 'newPolicy' | 'documents' | 'referredById'>;

/** Why this work item may not be marked Resolved yet: all the money has to be in first. */
export const ticketResolveProblem = (ticket: Checked): string | null => paymentProblem(ticket.ticketType, ticket.payment, ticket.newPolicy, 'Resolved');

export function ticketClosureProblem(ticket: Checked, canClose: boolean): string | null {
  if (!canClose) return 'Only an Admin or Super Admin can close a work item.';
  const unpaid = paymentProblem(ticket.ticketType, ticket.payment, ticket.newPolicy, 'Closed');
  if (unpaid) return unpaid;
  if (['General', 'DailyActivity'].includes(ticket.ticketType)) return null;
  if (!requiresPaymentCollection(ticket.ticketType) && Number(ticket.payment?.amount) > 0 && ticket.payment?.paymentStatus !== 'Paid') {
    return 'Record the payment as Paid before closing this work item.';
  }
  if (ticket.ticketType === 'Insurance') {
    const missing = missingNewPolicy(withReferral(ticket.newPolicy, ticket.referredById), ticket.documents);
    if (missing.length) return `Fill in the New Policy Details before closing: ${missing.join(', ')}.`;
  }
  return null;
}
