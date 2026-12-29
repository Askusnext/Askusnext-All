import type { QuoteRow } from '../types';

/** GST on a motor premium. Mirrors the backend: total premium = OD + TP + GST. */
export const QUOTE_GST_PERCENT = 18;

/** GST on the Third Party premium of a Goods Carrying commercial vehicle, cut from 18% by the GST Council from 22-09-2025. The OD premium still carries the usual 18%. */
export const GOODS_CARRIAGE_TP_GST_PERCENT = 5;

/** Where a policy is booked. Older quotes may hold other text, which is still shown as it is. */
export const BOOKED_VIA_OPTIONS = ['Own Portal', 'PB Partners Offline', 'PB Partners - Activity Points', 'Other'];

/** Marks the part of a TP premium that carries 18% GST (see withTpAddons). For the GST only: it is never shown as an add-on. */
export const AUTO_TP_ADDON = 'LL / NFPP & other TP covers';

/**
 * The basic TP premium the government sets for a goods vehicle (public carrier, not a three-wheeler), by GVW in kg:
 * notified from 01-06-2022 and still in force in December 2026. Update it when new rates are notified.
 */
const GOODS_TP_RATES: [upToKg: number, rate: number][] = [[7500, 16049], [12000, 27186], [20000, 35313], [40000, 43950], [Infinity, 44242]];
/** More than this above the set rate is not add-ons but another kind of vehicle, or new rates. */
const MAX_AUTO_TP_ADDONS = 2000;

/**
 * A Goods Carrying row with the part of its TP premium that carries 18% GST (LL to Paid Driver, NFPP Liability...) told
 * apart from the basic TP (5%). The basic TP is fixed by the GVW, so it is whatever comes on top of that.
 */
export function withTpAddons(r: QuoteRow, goodsCarriage: boolean, gvw?: string | null): QuoteRow {
  if (!goodsCarriage) return r;
  const kg = Number(/^\s*(\d+(?:\.\d+)?)\s*(?:kgs?\.?)?\s*$/i.exec((gvw ?? '').replace(/,/g, ''))?.[1]);
  const rate = kg > 0 ? GOODS_TP_RATES.find(([upTo]) => kg <= upTo)?.[1] : undefined;
  const extra = rate != null ? Math.round((r.tpPremium ?? 0) - rate) : 0;
  return extra > 0 && extra <= MAX_AUTO_TP_ADDONS ? { ...r, addons: [{ label: AUTO_TP_ADDON, amount: extra, side: 'TP' }] } : r;
}

/** A saved row as the Internal Quotes sheet now edits it: "PB Partners" goes by its new name, and there are no add-ons. */
export function toCurrentRow({ addons: _addons, ...r }: QuoteRow): QuoteRow {
  return r.partner?.trim().toLowerCase() === 'pb partners' ? { ...r, partner: 'PB Partners Offline' } : r;
}

/**
 * Net (OD + TP), GST and total premium of one quote; null when neither OD nor TP is entered. A Goods Carrying
 * commercial vehicle's basic TP premium is taxed at the lower rate; its OD premium and its TP add-ons (Legal
 * Liability to Paid Driver, NFPP Liability and the like, entered as TP-side add-ons) still carry the usual one.
 */
export function quotePremium(r: Pick<QuoteRow, 'odPremium' | 'tpPremium' | 'addons'>, goodsCarriage = false) {
  if (r.odPremium == null && r.tpPremium == null) return null;
  const od = r.odPremium ?? 0;
  const tp = r.tpPremium ?? 0;
  const net = od + tp;
  const gst = goodsCarriage
    ? Math.round((od * QUOTE_GST_PERCENT) / 100) + Math.round((splitAddons(r, 'TP').basic * GOODS_CARRIAGE_TP_GST_PERCENT) / 100)
      + Math.round((splitAddons(r, 'TP').addons.reduce((s, a) => s + a.amount, 0) * QUOTE_GST_PERCENT) / 100)
    : Math.round((net * QUOTE_GST_PERCENT) / 100);
  return { net, gst, total: Math.round(net + gst) };
}

/** A quote filled in the current way (OD / TP / commission %). Older quotes had every figure typed by hand. */
export const isAutoQuote = (r: QuoteRow) => [r.basicOd, r.odPremium, r.tpPremium, r.odCommissionPct, r.tpCommissionPct, r.activityPoints].some((v) => v != null);

/** PB Partners can pay in activity points instead of a commission %: each point is worth this many rupees, before TDS. */
export const POINT_VALUE = 10;

export const isPointsBased = (r: Pick<QuoteRow, 'partner'>) => /pb partner.*activity points/i.test(r.partner ?? '');

/** Own-damage figures: a Third Party policy has none of them, nor an IDV. */
export const OD_FIELDS = ['idv', 'basicOd', 'odDiscount', 'odPremium', 'odCommissionPct'] as const;

export const isThirdParty = (r: Pick<QuoteRow, 'policyType'>) => r.policyType === 'Third Party';

/** Where a quote is booked, for telling quotes apart: blank is our own portal, and plain "PB Partners" is its old name for offline. */
export function bookedVia(r: Pick<QuoteRow, 'partner'>): string {
  const via = (r.partner ?? '').trim().replace(/\s+/g, ' ') || 'Own Portal';
  return via.toLowerCase() === 'pb partners' ? 'PB Partners Offline' : via;
}

/** One quote per company, kind of cover and place of booking: PB Partners and our own portal may quote the same company. Mirrors the backend. */
export const quoteKey = (r: Pick<QuoteRow, 'insurer' | 'policyType' | 'partner'>) => `${r.insurer.trim().toLowerCase()}|${isThirdParty(r) ? 'tp' : 'package'}|${bookedVia(r).toLowerCase()}`;

/** A row nobody has typed anything into yet; its cover alone does not count. */
export const isBlankQuote = (r: QuoteRow) =>
  Object.entries(r).every(([k, v]) => k === 'policyType' || k === 'noOffer' || v == null || v === '' || (Array.isArray(v) && !v.length));

/**
 * Changes one row's cover. While that is the only thing being decided (no other row is filled, and all are of the same
 * kind), the blank rows follow it, so choosing Third Party turns the whole sheet into a Third Party one.
 */
export function changeCover(rows: QuoteRow[], i: number, cover?: string): QuoteRow[] {
  const others = rows.filter((_, ri) => ri !== i);
  const kindChanges = isThirdParty(rows[i]) !== isThirdParty({ policyType: cover });
  const follow = kindChanges && others.every((r) => isBlankQuote(r) && isThirdParty(r) === isThirdParty(rows[i]));
  return rows.map((r, ri) => (ri === i || follow ? { ...r, ...coverPatch(r, cover) } : r));
}

/** Whether this row has no use for the field. An older Third Party quote that does hold an OD figure still shows it. */
export const hidesField = (r: QuoteRow, key: string) =>
  (isPointsBased(r) ? key === 'odCommissionPct' || key === 'tpCommissionPct' : key === 'activityPoints') ||
  isThirdParty(r) && (OD_FIELDS as readonly string[]).includes(key) && !r[key as (typeof OD_FIELDS)[number]];

/** Choosing Third Party also clears the own-damage figures and add-ons, so nothing hidden is left in the totals. */
export function coverPatch(r: QuoteRow, policyType?: string): Partial<QuoteRow> {
  if (!isThirdParty({ policyType })) return { policyType };
  const addons = r.addons?.filter((a) => a.side === 'TP');
  return { policyType, ...Object.fromEntries(OD_FIELDS.map((k) => [k, undefined])), addons: addons?.length ? addons : undefined };
}

/** Moving between a commission % and activity points clears the one no longer used. */
export function bookedViaPatch(r: QuoteRow, partner: string): Partial<QuoteRow> {
  if (isPointsBased({ partner }) === isPointsBased(r)) return { partner };
  return isPointsBased({ partner }) ? { partner, odCommissionPct: undefined, tpCommissionPct: undefined } : { partner, activityPoints: undefined };
}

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
 * Our margin out of the total commission (after TDS). Up to 50 it is all ours: no customer discount.
 * Above that we keep 40% and the customer gets 60% (our own lead), or half each when an Askus Partner
 * referred the customer. On our own lead we keep at least 50, so 100 is shared 50 / 50. Our margin stops at 2,000 (2,500 when referred,
 * so that the partner's 40% of it can reach 1,000); everything above is the customer's.
 * A referral commission is paid out of our margin, never out of the customer's share.
 * Examples: 1,000 -> 400 / 600, referred 500 / 500; 6,000 -> 2,000 / 4,000, referred 2,500 / 3,500.
 */
export const NO_SHARE_UP_TO = 50;
export const MARGIN_SHARE = 0.4;
export const REFERRED_MARGIN_SHARE = 0.5;
export const MARGIN_MAX = 2000;
export const REFERRED_MARGIN_MAX = 2500;

export function ourMargin(commission: number, referred: boolean): number {
  if (commission <= 0) return 0;
  if (commission <= NO_SHARE_UP_TO) return commission;
  const share = referred ? REFERRED_MARGIN_SHARE * commission : Math.max(NO_SHARE_UP_TO, MARGIN_SHARE * commission);
  return Math.round(Math.min(referred ? REFERRED_MARGIN_MAX : MARGIN_MAX, share));
}

/** Up to this total commission no referral commission is due. */
export const NO_REFERRAL_UP_TO = 100;
/** The Askus Partner's part of our margin on a customer they referred; we keep the other 60%. */
export const REFERRAL_SHARE = 0.4;
/** The most that may ever be entered as a referral commission. */
export const REFERRAL_MAX = 1000;

/** What an Askus Partner gets for a referral, by total commission: 40% of our margin, so at most 1,000 (from a commission of 5,000). */
export function referralCommission(commission: number): number {
  if (commission <= NO_REFERRAL_UP_TO) return 0;
  return Math.round(Math.min(REFERRAL_MAX, REFERRAL_SHARE * ourMargin(commission, true)));
}

/**
 * Works out every figure that follows from others. The web app and the server use the same rules:
 * - OD premium = basic OD less the OD discount %, when the basic OD is entered
 * - Total premium = OD + TP + GST, in whole rupees
 * - Commission before TDS = OD premium × OD commission % + TP premium × TP commission % (on premium before GST)
 *   Booked through PB Partners on activity points, it is points × 10 rupees instead
 * - Total commission = that less TDS (see tdsPercent)
 * - Our margin = all of the commission up to 50, else 40% of it but at least 50 (50% when `referred` by an Askus Partner), at most 2,000 (2,500 when referred; see ourMargin)
 * - Customer discount = total commission − our margin (never below 0)
 *   unless staff chose no discount or typed their own amount (see applyOfferChoice)
 * - Customer pays = total premium − customer discount (the total premium when there is no commission)
 * Each is worked out afresh, so a figure whose inputs were cleared is cleared too. Older quotes, typed by hand,
 * are left exactly as they were.
 */
export function calcQuote(input: QuoteRow, referred = false, goodsCarriage = false): QuoteRow {
  return applyOfferChoice(calcFigures(input, referred, goodsCarriage));
}

/**
 * Staff's own say on the customer discount: none at all (`noOffer`), or an amount typed in (`customOffer`) instead of
 * the worked-out one. What the customer does not get stays with us, so our margin is the rest of the commission.
 */
function applyOfferChoice(r: QuoteRow): QuoteRow {
  if (!r.noOffer && r.customOffer == null) return r;
  const offer = r.noOffer ? 0 : r.customOffer ?? 0;
  return {
    ...r,
    offer,
    margin: r.commission != null ? r.commission - offer : r.margin,
    payable: r.policyAmount != null ? Math.max(0, r.policyAmount - offer) : r.payable,
  };
}

function calcFigures(input: QuoteRow, referred: boolean, goodsCarriage: boolean): QuoteRow {
  if (!isAutoQuote(input)) return { ...input };
  // With the basic OD (before discount) entered, the OD premium follows from it and the discount %.
  const r = input.basicOd != null ? { ...input, odPremium: Math.round(input.basicOd * (1 - (input.odDiscount ?? 0) / 100)) } : input;
  const policyAmount = quotePremium(r, goodsCarriage)?.total;
  const gross = isPointsBased(r)
    ? (r.activityPoints != null ? Math.round(r.activityPoints * POINT_VALUE) : undefined)
    : r.odCommissionPct != null || r.tpCommissionPct != null
    ? Math.round(((r.odPremium ?? 0) * (r.odCommissionPct ?? 0) + (r.tpPremium ?? 0) * (r.tpCommissionPct ?? 0)) / 100)
    : undefined;
  // The total commission is what is left after TDS.
  const tdsPct = tdsPercent(r);
  const tds = gross != null ? Math.round((gross * tdsPct) / 100) : undefined;
  const commission = gross != null ? gross - (tds ?? 0) : undefined;
  // Our margin follows from the commission; it is not typed in.
  const margin = commission != null ? Math.min(commission, ourMargin(commission, referred)) : undefined;
  const offer = commission != null ? Math.max(0, commission - (margin ?? 0)) : undefined;
  const payable = policyAmount != null ? Math.max(0, policyAmount - (offer ?? 0)) : undefined;
  return { ...r, policyAmount, tdsPct: gross != null ? tdsPct : undefined, tds, commission, margin, offer, payable };
}

/**
 * What is wrong with a quote's margin, if anything. Our margin comes out of the commission, so it must be entered
 * whenever there is a commission (0 passes all of it on) and cannot be more than the commission.
 */
export function marginProblem(r: QuoteRow): string | null {
  // Judged on the worked-out row: the margin is calculated, so a newly typed row does not carry one yet.
  const { commission: c, margin, offer, policyAmount } = calcQuote(r);
  if (!r.noOffer && r.customOffer != null) {
    if (c != null && (offer ?? 0) > c) return 'the customer discount is more than the total commission';
    if (policyAmount != null && (offer ?? 0) > policyAmount) return 'the customer discount is more than the total premium';
  }
  if (c == null) return null;
  if (margin == null) return 'enter Our Margin (0 to pass the whole commission on)';
  if (margin > c) return 'our margin is more than the total commission';
  return null;
}

/** One side's premium split into the plain cover and its add-ons. Mirrors the backend. */
export function splitAddons(r: Pick<QuoteRow, 'odPremium' | 'tpPremium' | 'addons'>, side: 'OD' | 'TP') {
  const addons = (r.addons ?? []).filter((a) => a.side === side);
  const total = (side === 'OD' ? r.odPremium : r.tpPremium) ?? 0;
  return { addons, total, basic: total - addons.reduce((s, a) => s + a.amount, 0) };
}

export interface UpiPayee { id: string; name: string }

/** Opens the customer's UPI app (GPay, PhonePe...) with the amount filled in. Only phones can follow it. */
export function upiLink(payee: UpiPayee, amount: number, note: string) {
  const q = { pa: payee.id, pn: payee.name, am: amount.toFixed(2), cu: 'INR', tn: note.slice(0, 80) };
  return `upi://pay?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;
}

/** Mirrors the backend: only a web payment page or a UPI link may be handed to a customer. */
export const isPaymentLink = (url: string) => /^(https:\/\/[^\s/]+\.[^\s]+|upi:\/\/pay\?[^\s]+)$/i.test(url);

/**
 * The quotes as the customer reads them: Third Party first, then the package policies, each under its own title. With only
 * one kind there is a single untitled group. `i` stays the row's place in the saved list: links and payments go by it. Mirrors the backend.
 */
export function quoteSections<R extends { policyType?: string | null }>(rows: R[]): { title: string | null; rows: { r: R; i: number }[] }[] {
  const all = rows.map((r, i) => ({ r, i }));
  const tp = all.filter(({ r }) => r.policyType === 'Third Party');
  if (!tp.length || tp.length === all.length) return [{ title: null, rows: all }];
  return [{ title: 'Third Party policy', rows: tp }, { title: 'Package policy (own damage + third party)', rows: all.filter(({ r }) => r.policyType !== 'Third Party') }];
}
