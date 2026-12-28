import { STAFF_KEYS, authFetch } from './session';

export type SentVia = 'whatsapp' | 'sms' | 'email' | 'gmail' | 'telegram' | 'share' | 'copy_link' | 'copy_message' | 'copy_image' | 'qr' | 'download';
export type SentWhat = 'quotation' | 'premium_intimation' | 'payment_link' | 'reminder' | 'policy_copy';

// Sending happens in the person's own app, so a problem with the note must never get in its way.
const note = (path: string, body: object) => { void authFetch(STAFF_KEYS, path, { method: 'POST', body }).catch(() => undefined); };

/** Records on the work item that something was sent (or copied, to send) to the customer; the server adds the amounts. */
export const noteSent = (ticketId: string, what: SentWhat) => (via: SentVia) => note(`/tickets/${ticketId}/sent`, { what, via });
export const noteLeadSent = (leadId: string) => (via: SentVia) => note(`/leads/${leadId}/sent`, { via });
