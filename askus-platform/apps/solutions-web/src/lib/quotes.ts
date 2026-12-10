import type { QuoteRow } from '../types';

/** GST on a motor premium. Mirrors the backend: total premium = OD + TP + GST. */
export const QUOTE_GST_PERCENT = 18;

/** Where a policy is booked. Older quotes may hold other text, which is still shown as it is. */
export const BOOKED_VIA_OPTIONS = ['Own Portal', 'PB Partners', 'Other'];

/** Net (OD + TP), GST and total premium of one quote; null when neither OD nor TP is entered. */
export function quotePremium(r: Pick<QuoteRow, 'odPremium' | 'tpPremium'>) {
  if (r.odPremium == null && r.tpPremium == null) return null;
  const net = (r.odPremium ?? 0) + (r.tpPremium ?? 0);
  const gst = Math.round((net * QUOTE_GST_PERCENT) / 100);
  return { net, gst, total: net + gst };
}

/**
 * Fills in what follows from the figures typed in (mirrors the backend, which recomputes on save):
 * - Total premium = OD + TP + GST
 * - Total commission = OD premium × OD commission % + TP premium × TP commission % (on premium before GST)
 * - Customer discount = total commission − our margin (never below 0)
 * - Customer pays = total premium − customer discount
 * A figure is left as it was when what it is worked out from is missing (older quotes).
 */
export function calcQuote(r: QuoteRow): QuoteRow {
  const out = { ...r };
  const p = quotePremium(r);
  if (p) out.policyAmount = p.total;
  if (r.odCommissionPct != null || r.tpCommissionPct != null) {
    out.commission = Math.round(((r.odPremium ?? 0) * (r.odCommissionPct ?? 0) + (r.tpPremium ?? 0) * (r.tpCommissionPct ?? 0)) / 100);
  }
  if (out.commission != null) out.offer = Math.max(0, out.commission - (r.margin ?? 0));
  if (out.policyAmount != null && out.offer != null) out.payable = Math.max(0, out.policyAmount - out.offer);
  return out;
}

/** Our margin is taken out of the commission, so it cannot be more than the commission. */
export const marginTooHigh = (r: QuoteRow) => {
  const c = calcQuote(r).commission;
  return c != null && (r.margin ?? 0) > c;
};
