import type { QuoteRow } from '../types';

/** GST on a motor premium. Mirrors the backend: policy amount = OD + TP + GST. */
export const QUOTE_GST_PERCENT = 18;

/** Net (OD + TP), GST and total premium of one quote; null when neither OD nor TP is entered. */
export function quotePremium(r: Pick<QuoteRow, 'odPremium' | 'tpPremium'>) {
  if (r.odPremium == null && r.tpPremium == null) return null;
  const net = (r.odPremium ?? 0) + (r.tpPremium ?? 0);
  const gst = Math.round((net * QUOTE_GST_PERCENT) / 100);
  return { net, gst, total: net + gst };
}
