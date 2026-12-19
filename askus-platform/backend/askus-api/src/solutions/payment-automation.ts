/** What happens by itself once a customer's online payment is confirmed by the gateway. Pure rules, no database. */

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * The status an insurance work item moves to on its own when the first payment arrives: an untouched Open item has
 * work to do now. Anything already moved, resolved or closed by a person stays exactly where they put it.
 */
export function statusAfterPayment(status: string, ticketType: string): 'InProgress' | null {
  return status === 'Open' && (ticketType === 'Insurance' || ticketType === 'NewInsurance') ? 'InProgress' : null;
}

/** The quotation row a Cashfree link was made for, read from its id (q-<ticket>-<row>-<hash>); null for any other id. */
export function rowOfLink(linkId: string): number | null {
  const row = /^q-[0-9a-f]{32}-(\d{1,2})-/.exec(linkId)?.[1];
  return row === undefined ? null : Number(row);
}

/** The message the customer gets as a receipt. */
export function customerReceipt(p: { name: string; amount: number; insurer?: string; ticketNumber: string; transactionId: string }): string {
  return `Hello ${p.name || 'Customer'}, we received your payment of ${inr(p.amount)}${p.insurer ? ` for ${p.insurer} insurance` : ''} (ref ${p.ticketNumber}, transaction ${p.transactionId}). Your policy will be issued shortly. Thank you. — AskUs`;
}

/** The alert for whoever owns the work item. A second payment on one item is called out, since it may be a double charge. */
export function staffAlert(p: { ticketNumber: string; customerName: string; amount: number; insurer?: string; transactionId: string; duplicate: boolean }) {
  return {
    subject: p.duplicate ? `Check: another payment on ${p.ticketNumber}` : `Payment received: ${p.ticketNumber}`,
    text: p.duplicate
      ? `${p.ticketNumber} (${p.customerName}) was already paid, and another ${inr(p.amount)} arrived (${p.transactionId}). Please check for a double payment and refund if needed.`
      : `${p.customerName} paid ${inr(p.amount)}${p.insurer ? ` for ${p.insurer}` : ''} on ${p.ticketNumber} (${p.transactionId}). The work item is now In Progress: please issue the policy.`,
  };
}
