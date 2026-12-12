import { STAFF_KEYS, authFetch } from './session';
import type { LetterpadData } from '../components/QuotationLetterpad';

/** Staff: makes the customer's 7-day web link. */
export async function quotationWebLink(ticketId: string) {
  const r = await authFetch<{ token: string; expiresAt: string }>(STAFF_KEYS, `/tickets/${ticketId}/quotation-link`, { method: 'POST' });
  return { url: `${window.location.origin}/q/${r.token}`, expiresAt: r.expiresAt };
}

/** Customer: no sign-in, the token in the link is the permission. */
export async function publicQuotation(token: string): Promise<LetterpadData & { pdfUrl?: string | null }> {
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? ''}/public/quotations/${encodeURIComponent(token)}`);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.rows) throw new Error(res.status === 404 && body?.message ? body.message : 'Could not load the quotation. Please try again.');
  return body;
}
