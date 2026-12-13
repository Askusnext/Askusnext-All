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
  return { net, gst, total: Math.round(net + gst) };
}

/** A quote filled in the current way (OD / TP / commission %). Older quotes had every figure typed by hand. */
export const isAutoQuote = (r: QuoteRow) => [r.odPremium, r.tpPremium, r.odCommissionPct, r.tpCommissionPct].some((v) => v != null);

/**
 * Works out every figure that follows from others. The web app and the server use the same rules:
 * - Total premium = OD + TP + GST, in whole rupees
 * - Total commission = OD premium × OD commission % + TP premium × TP commission % (on premium before GST)
 * - Customer discount = total commission − our margin (never below 0)
 * - Customer pays = total premium − customer discount (the total premium when there is no commission)
 * Each is worked out afresh, so a figure whose inputs were cleared is cleared too. Older quotes, typed by hand,
 * are left exactly as they were.
 */
export function calcQuote(r: QuoteRow): QuoteRow {
  if (!isAutoQuote(r)) return { ...r };
  const policyAmount = quotePremium(r)?.total;
  const commission = r.odCommissionPct != null || r.tpCommissionPct != null
    ? Math.round(((r.odPremium ?? 0) * (r.odCommissionPct ?? 0) + (r.tpPremium ?? 0) * (r.tpCommissionPct ?? 0)) / 100)
    : undefined;
  const offer = commission != null ? Math.max(0, commission - (r.margin ?? 0)) : undefined;
  const payable = policyAmount != null ? Math.max(0, policyAmount - (offer ?? 0)) : undefined;
  return { ...r, policyAmount, commission, offer, payable };
}

/**
 * What is wrong with a quote's margin, if anything. Our margin comes out of the commission, so it must be entered
 * whenever there is a commission (0 passes all of it on) and cannot be more than the commission.
 */
export function marginProblem(r: QuoteRow): string | null {
  const c = calcQuote(r).commission;
  if (c == null) return null;
  if (r.margin == null) return 'enter Our Margin (0 to pass the whole commission on)';
  if (r.margin > c) return 'our margin is more than the total commission';
  return null;
}

/** One side's premium split into the plain cover and its add-ons. Mirrors the backend. */
export function splitAddons(r: Pick<QuoteRow, 'odPremium' | 'tpPremium' | 'addons'>, side: 'OD' | 'TP') {
  const addons = (r.addons ?? []).filter((a) => a.side === side);
  const total = (side === 'OD' ? r.odPremium : r.tpPremium) ?? 0;
  return { addons, total, basic: total - addons.reduce((s, a) => s + a.amount, 0) };
}

export function addonProblem(r: Pick<QuoteRow, 'odPremium' | 'tpPremium' | 'addons'>): string | null {
  for (const side of ['OD', 'TP'] as const) {
    if (splitAddons(r, side).basic < 0) return `the ${side} add-ons are more than the ${side} premium`;
  }
  return null;
}

export interface UpiPayee { id: string; name: string }

/** Opens the customer's UPI app (GPay, PhonePe...) with the amount filled in. Only phones can follow it. */
export function upiLink(payee: UpiPayee, amount: number, note: string) {
  const q = { pa: payee.id, pn: payee.name, am: amount.toFixed(2), cu: 'INR', tn: note.slice(0, 80) };
  return `upi://pay?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;
}

/** Mirrors the backend: only a web payment page or a UPI link may be handed to a customer. */
export const isPaymentLink = (url: string) => /^(https:\/\/[^\s/]+\.[^\s]+|upi:\/\/pay\?[^\s]+)$/i.test(url);
