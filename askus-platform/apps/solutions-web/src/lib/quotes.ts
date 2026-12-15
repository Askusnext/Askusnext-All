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
export const isAutoQuote = (r: QuoteRow) => [r.basicOd, r.odPremium, r.tpPremium, r.odCommissionPct, r.tpCommissionPct].some((v) => v != null);

/**
 * TDS cut from the commission, in percent. Booked through PB Partners it is 2%. Booked on our own portal it depends on
 * the insurer: Oriental 0%, National 10%, United India 5%, New India 5%; any other insurer has none.
 */
export function tdsPercent(r: Pick<QuoteRow, 'insurer' | 'partner'>): number {
  const via = (r.partner ?? '').trim().toLowerCase();
  if (via.includes('pb partner')) return 2;
  if (via && via !== 'own portal') return 0; // another booking channel; a blank one is shown as Own Portal
  const name = (r.insurer ?? '').toLowerCase();
  if (name.includes('new india')) return 5;
  if (name.includes('united')) return 5;
  if (name.includes('national')) return 10;
  return 0; // Oriental, and any insurer without a TDS rule
}

/**
 * Our margin out of the total commission (after TDS), worked out by one formula, never below 50 and never above 2,000:
 *   - the first 2,000 of commission is shared equally: 50% to us, 50% to the customer
 *   - from 2,000 to 6,000 the customer gets more: we keep 25% of each extra rupee
 *   - that share is then held between the minimum 50 and the maximum 2,000 (so up to 100 of commission we keep 50,
 *     and from 6,000 on we keep 2,000, the rest is the customer's)
 *   - under 50 of commission there is nothing to share: all of it is ours and there is no offer
 * Examples: 70 -> 50 / 20, 200 -> 100 / 100, 500 -> 250 / 250, 3,000 -> 1,250 / 1,750, 9,000 -> 2,000 / 7,000.
 */
export const MARGIN_MIN = 50;
export const MARGIN_MAX = 2000;

export function ourMargin(commission: number): number {
  if (commission <= 0) return 0;
  if (commission < MARGIN_MIN) return commission;
  const equal = Math.min(commission, 2000) * 0.5;
  const taper = Math.max(0, commission - 2000) * 0.25;
  return Math.round(Math.min(MARGIN_MAX, Math.max(MARGIN_MIN, equal + taper)));
}

/**
 * Works out every figure that follows from others. The web app and the server use the same rules:
 * - OD premium = basic OD less the OD discount %, when the basic OD is entered
 * - Total premium = OD + TP + GST, in whole rupees
 * - Commission before TDS = OD premium × OD commission % + TP premium × TP commission % (on premium before GST)
 * - Total commission = that less TDS (see tdsPercent)
 * - Our margin = taken from the commission slabs (see ourMargin)
 * - Customer discount = total commission − our margin (never below 0)
 * - Customer pays = total premium − customer discount (the total premium when there is no commission)
 * Each is worked out afresh, so a figure whose inputs were cleared is cleared too. Older quotes, typed by hand,
 * are left exactly as they were.
 */
export function calcQuote(input: QuoteRow): QuoteRow {
  if (!isAutoQuote(input)) return { ...input };
  // With the basic OD (before discount) entered, the OD premium follows from it and the discount %.
  const r = input.basicOd != null ? { ...input, odPremium: Math.round(input.basicOd * (1 - (input.odDiscount ?? 0) / 100)) } : input;
  const policyAmount = quotePremium(r)?.total;
  const gross = r.odCommissionPct != null || r.tpCommissionPct != null
    ? Math.round(((r.odPremium ?? 0) * (r.odCommissionPct ?? 0) + (r.tpPremium ?? 0) * (r.tpCommissionPct ?? 0)) / 100)
    : undefined;
  // The total commission is what is left after TDS.
  const tdsPct = tdsPercent(r);
  const tds = gross != null ? Math.round((gross * tdsPct) / 100) : undefined;
  const commission = gross != null ? gross - (tds ?? 0) : undefined;
  // Our margin follows from the commission; it is not typed in.
  const margin = commission != null ? Math.min(commission, ourMargin(commission)) : undefined;
  const offer = commission != null ? Math.max(0, commission - (margin ?? 0)) : undefined;
  const payable = policyAmount != null ? Math.max(0, policyAmount - (offer ?? 0)) : undefined;
  return { ...r, policyAmount, tdsPct: gross != null ? tdsPct : undefined, tds, commission, margin, offer, payable };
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
