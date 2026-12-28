import { renderQuotationSheetPdf, type SheetOptions } from './quotation-sheet';

/** An add-on cover. Its amount is part of that side's premium (before GST), listed so the customer can see it. */
export interface QuoteAddon {
  label: string;
  amount: number;
  side: 'OD' | 'TP';
}

/** One side's premium split into the plain cover and its add-ons. */
export function splitAddons(r: Pick<QuoteRow, 'odPremium' | 'tpPremium' | 'addons'>, side: 'OD' | 'TP') {
  const addons = (r.addons ?? []).filter((a) => a.side === side);
  const total = (side === 'OD' ? r.odPremium : r.tpPremium) ?? 0;
  return { addons, total, basic: total - addons.reduce((s, a) => s + a.amount, 0) };
}

/** Only a web payment page or a UPI link may be handed to a customer (never javascript: and the like). */
export const isPaymentLink = (url: string) => /^(https:\/\/[^\s/]+\.[^\s]+|upi:\/\/pay\?[^\s]+)$/i.test(url);

/** Add-ons can never come to more than the premium they are part of. */
export function addonProblem(r: Pick<QuoteRow, 'odPremium' | 'tpPremium' | 'addons'>): string | null {
  for (const side of ['OD', 'TP'] as const) {
    if (splitAddons(r, side).basic < 0) return `the ${side} add-ons are more than the ${side} premium`;
  }
  return null;
}

/** One insurer's quote for the vehicle. Every figure is typed in directly: nothing here is derived from another. */
export interface QuoteRow {
  addons?: QuoteAddon[];
  /** Where the customer pays for this insurer's policy: an https:// payment page or a upi://pay link. */
  paymentLink?: string;
  insurer: string;
  partner?: string;
  policyType?: string;
  idv?: number;
  /** Own Damage premium, before GST. */
  odPremium?: number;
  /** Third Party premium, before GST. */
  tpPremium?: number;
  /** OD + TP + GST; worked out from them whenever either is given. */
  policyAmount?: number;
  /** Commission we get on the OD / TP premium, in percent. */
  odCommissionPct?: number;
  tpCommissionPct?: number;
  /** Free-text commission note from older quotes; replaced by the two percentages above. */
  percentage?: string;
  tdsPct?: number;
  tds?: number;
  commission?: number;
  margin?: number;
  offer?: number;
  /** Staff chose to give the customer no discount on this quote. */
  noOffer?: boolean;
  /** Discount typed in by staff, used instead of the worked-out one. */
  customOffer?: number;
  payable?: number;
  /** Own Damage premium before the discount; when given, the OD premium is worked out from it and `odDiscount`. */
  basicOd?: number;
  odDiscount?: number;
  gridPoints?: string;
  /** PB Partners activity points, when the commission is paid in points (see isPointsBased). */
  activityPoints?: number;
}

export interface QuotationComparisonData {
  quoteDate?: string;
  ccGvw?: string;
  rows: QuoteRow[];
}

export interface QuotationContext {
  customerName: string;
  vehicleRegNo: string;
  makeModel: string;
  expiryDate?: string | null;
  registrationDate?: string | null;
  fuelType?: string | null;
}


/** GST on a motor premium. Policy amount = OD + TP + GST. */
export const QUOTE_GST_PERCENT = 18;

/** GST on the Third Party premium of a Goods Carrying commercial vehicle, cut from 18% by the GST Council from 22-09-2025. The OD premium still carries the usual 18%. */
export const GOODS_CARRIAGE_TP_GST_PERCENT = 5;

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

/** Refuses a referral commission above the most we pay. One saved before that limit may stay as it is (`saved`). */
export const referralTooHigh = (amount: number | null | undefined, saved?: number | null) => (amount ?? 0) > REFERRAL_MAX && amount !== saved;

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

/** Where a quote is booked, for telling quotes apart: blank is our own portal, and plain "PB Partners" is its old name for offline. */
export function bookedVia(r: Pick<QuoteRow, 'partner'>): string {
  const via = (r.partner ?? '').trim().replace(/\s+/g, ' ') || 'Own Portal';
  return via.toLowerCase() === 'pb partners' ? 'PB Partners Offline' : via;
}

/** A company's quotes of one kind: it may quote both Third Party and a package policy. */
export const companyKey = (r: Pick<QuoteRow, 'insurer' | 'policyType'>) => `${r.insurer.trim().toLowerCase()}|${r.policyType === 'Third Party' ? 'tp' : 'package'}`;
/** One quote per company, kind of cover and place of booking: PB Partners and our own portal may quote the same company. */
export const quoteKey = (r: Pick<QuoteRow, 'insurer' | 'policyType' | 'partner'>) => `${companyKey(r)}|${bookedVia(r).toLowerCase()}`;
export function hasDuplicateQuote(rows: Pick<QuoteRow, 'insurer' | 'policyType' | 'partner'>[]): boolean {
  const keys = rows.map(quoteKey);
  return new Set(keys).size !== keys.length;
}

export function withQuoteCalculations(data: QuotationComparisonData, referred = false, goodsCarriage = false): QuotationComparisonData {
  return { ...data, rows: data.rows.map((r) => calcQuote(r, referred, goodsCarriage)) };
}

/** The customer's quotation PDF. The internal figures (commission, our margin) are only ever shown on screen, in Internal Quotes. */
export function renderQuotationPdf(ctx: QuotationContext, data: QuotationComparisonData, opts: SheetOptions = {}): Promise<Buffer> {
  return renderQuotationSheetPdf({ ...ctx, quoteDate: data.quoteDate, ccGvw: data.ccGvw, rows: data.rows }, opts);
}
