import type { Ticket, TicketType } from '../types';
import { missingNewPolicy, withReferral } from './newPolicy';
import { PAYMENT_COLLECTION_TYPES, paymentProblem } from './paymentBalance';

export const requiresPaymentCollection = (type: TicketType) => PAYMENT_COLLECTION_TYPES.includes(type);

type Checked = Pick<Ticket, 'ticketType' | 'payment' | 'newPolicy' | 'documents' | 'referredById'>;

/** Why this work item may not be marked Resolved yet: all the money has to be in first. */
export const ticketResolveProblem = (ticket: Checked): string | null => paymentProblem(ticket.ticketType, ticket.payment, ticket.newPolicy, 'Resolved');

/** Why this cannot be marked Lost: a customer who has paid, or whose policy is bought, did go ahead. The server has the same rule. */
export function ticketLostProblem({ ticketType, payment, newPolicy }: Checked): string | null {
  if (['General', 'DailyActivity'].includes(ticketType)) return 'Only work for a customer can be marked Lost.';
  const got = Number(payment?.collectedAmount ?? 0);
  if (got > 0 || payment?.paymentStatus === 'Paid') return `${got > 0 ? `₹${got.toLocaleString('en-IN')} has` : 'Money has'} been received from this customer. Return it and cancel its entry before marking this Lost.`;
  if (newPolicy?.policyNumber || newPolicy?.paidByStaff) return 'A policy has already been bought for this customer, so this cannot be marked Lost.';
  return null;
}

/** Finishing work needs an owner, who then gets the renewal reminders. Staff finishing unassigned work take it as theirs. */
export const ownerProblem = (ticket: { ticketType: TicketType; assignedToId?: string | null }, isAdmin: boolean) =>
  isAdmin && !ticket.assignedToId && !['General', 'DailyActivity'].includes(ticket.ticketType)
    ? 'Nobody is assigned to this work item. Choose who looks after this customer (Edit, Assigned To) first.' : null;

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
