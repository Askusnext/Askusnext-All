import { COLORS, factsGrid, letterheadPdf, rupee, titlePill } from './letterhead-pdf';
import { renderCustomerQuotePdf } from './quotation-customer-pdf';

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

const money = (n?: number) => (n != null ? rupee(n) : '—');

/** GST on a motor premium. Policy amount = OD + TP + GST. */
export const QUOTE_GST_PERCENT = 18;

/** Net (OD + TP), GST and total premium of one quote; null when neither OD nor TP is entered. */
export function quotePremium(r: Pick<QuoteRow, 'odPremium' | 'tpPremium'>) {
  if (r.odPremium == null && r.tpPremium == null) return null;
  const net = (r.odPremium ?? 0) + (r.tpPremium ?? 0);
  const gst = Math.round((net * QUOTE_GST_PERCENT) / 100);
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
 * Our margin out of the total commission (after TDS):
 *   - under 50 there is nothing to share: all of it is ours and there is no offer
 *   - the first 50 is ours; above that we keep 40% of every rupee (4 of each 10) and the customer gets 60%
 *   - our margin stops at 2,000 (reached at a commission of 4,925); everything above is the customer's
 * Examples: 100 -> 70 / 30, 500 -> 230 / 270, 1,958 -> 813 / 1,145, 5,000 -> 2,000 / 3,000, 9,000 -> 2,000 / 7,000.
 */
export const MARGIN_BASE = 50;
export const MARGIN_SHARE = 0.4;
export const MARGIN_MAX = 2000;

export function ourMargin(commission: number): number {
  if (commission <= 0) return 0;
  if (commission < MARGIN_BASE) return commission;
  return Math.round(Math.min(MARGIN_MAX, MARGIN_BASE + MARGIN_SHARE * (commission - MARGIN_BASE)));
}

/**
 * Works out every figure that follows from others. The web app and the server use the same rules:
 * - OD premium = basic OD less the OD discount %, when the basic OD is entered
 * - Total premium = OD + TP + GST, in whole rupees
 * - Commission before TDS = OD premium × OD commission % + TP premium × TP commission % (on premium before GST)
 *   Booked through PB Partners on activity points, it is points × 10 rupees instead
 * - Total commission = that less TDS (see tdsPercent)
 * - Our margin = 50 plus 40% of the commission above 50, at most 2,000 (see ourMargin)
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
  // Judged on the worked-out row: the margin is calculated, so a newly typed row does not carry one yet.
  const { commission: c, margin } = calcQuote(r);
  if (c == null) return null;
  if (margin == null) return 'enter Our Margin (0 to pass the whole commission on)';
  if (margin > c) return 'our margin is more than the total commission';
  return null;
}

/** One quote per company for each kind of cover: the same company may quote both Third Party and a package policy. */
export function hasDuplicateQuote(rows: Pick<QuoteRow, 'insurer' | 'policyType'>[]): boolean {
  const keys = rows.map((r) => `${r.insurer.trim().toLowerCase()}|${r.policyType === 'Third Party' ? 'tp' : 'package'}`);
  return new Set(keys).size !== keys.length;
}

export function withQuoteCalculations(data: QuotationComparisonData): QuotationComparisonData {
  return { ...data, rows: data.rows.map(calcQuote) };
}

type Col = { t: string; w: number; a: 'left' | 'right' | 'center'; v: (r: QuoteRow) => string };
const odDisc = (r: QuoteRow) => (r.odDiscount != null ? `${r.odDiscount}%` : '—');
const commPct = (r: QuoteRow) =>
  isPointsBased(r) ? (r.activityPoints != null ? `${r.activityPoints} pts` : '—') :
  r.odCommissionPct != null || r.tpCommissionPct != null ? `${r.odCommissionPct ?? 0}% / ${r.tpCommissionPct ?? 0}%` : r.percentage || '—';

// Widths are shares of the content width and add up to exactly 1, so the last column stays on the page.
const ASKUS_COLS: Col[] = [
  { t: 'Insurer', w: 0.1, a: 'left', v: (r) => r.insurer || '—' },
  { t: 'Grid', w: 0.05, a: 'left', v: (r) => r.gridPoints?.trim() || '—' },
  { t: 'Booked Via', w: 0.08, a: 'left', v: (r) => r.partner || '—' },
  { t: 'Cover Type', w: 0.08, a: 'left', v: (r) => r.policyType || '—' },
  { t: 'IDV', w: 0.07, a: 'right', v: (r) => money(r.idv) },
  { t: 'OD Premium', w: 0.07, a: 'right', v: (r) => money(r.odPremium) },
  { t: 'OD Disc.', w: 0.05, a: 'right', v: odDisc },
  { t: 'TP Premium', w: 0.07, a: 'right', v: (r) => money(r.tpPremium) },
  { t: 'Total Premium', w: 0.08, a: 'right', v: (r) => money(r.policyAmount) },
  { t: 'OD / TP Comm.', w: 0.08, a: 'center', v: commPct },
  { t: 'Commission', w: 0.07, a: 'right', v: (r) => money(r.commission) },
  { t: 'Our Margin', w: 0.06, a: 'right', v: (r) => money(r.margin) },
  { t: 'Cust. Discount', w: 0.07, a: 'right', v: (r) => money(r.offer) },
  { t: 'Customer Pays', w: 0.07, a: 'right', v: (r) => money(r.payable) },
];


const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB').replace(/\//g, '-') : '—');

/** The quotation grid with everything behind each quote (commission, our margin, grid points): Askus only. */
export function renderQuotationComparisonPdf(ctx: QuotationContext, data: QuotationComparisonData, opts: { customerCopy?: boolean; webUrl?: string | null; upi?: boolean; gateway?: boolean } = {}): Promise<Buffer> {
  if (opts.customerCopy) return renderCustomerQuotePdf(ctx, data, opts.webUrl, opts.upi, opts.gateway);
  const { teal, ink, muted, line, panel } = COLORS;
  const { doc, pageW, top, margin: M, finish } = letterheadPdf(true);
  const contentW = pageW - M * 2;
  let y = titlePill(doc, 'MOTOR INSURANCE QUOTATION', top + 14) + 14;

  const third = contentW / 3;
  y = factsGrid(doc, M, y, [third * 0.38, third * 0.62, third * 0.38, third * 0.62, third * 0.38, third * 0.62], [
    ['Customer', ctx.customerName || '—', 'Vehicle No.', ctx.vehicleRegNo || '—', 'Date', data.quoteDate || fmtDate(new Date().toISOString())],
    ['Make / Model', ctx.makeModel || '—', 'Reg. Date', fmtDate(ctx.registrationDate), 'Expiry Date', fmtDate(ctx.expiryDate)],
    ['SC/CC/GVW', data.ccGvw || '—', '', '', '', ''],
  ], 20) + 14;

  const cols = ASKUS_COLS.map((c) => ({ ...c, w: c.w * contentW }));
  const headH = 28;
  const rowH = 17;
  const size = 7;

  const drawRow = (cells: string[], ry: number, h: number, o: { font: string; size: number; color: string; wrap?: boolean }) => {
    let x = M;
    cols.forEach((c, i) => {
      doc.font(o.font).fontSize(o.size).fillColor(o.color);
      // Header titles may take two lines; they are centred vertically on however many lines they need.
      const textH = o.wrap ? doc.heightOfString(cells[i], { width: c.w - 8 }) : o.size;
      doc.text(cells[i], x + 4, ry + (h - textH) / 2, o.wrap
        ? { width: c.w - 8, align: c.a, height: h - 4 }
        : { width: c.w - 8, align: c.a, lineBreak: false, ellipsis: true });
      x += c.w;
    });
  };

  doc.rect(M, y, contentW, headH).fill(teal);
  drawRow(cols.map((c) => c.t), y, headH, { font: 'Helvetica-Bold', size, color: '#fff', wrap: true });
  y += headH;
  data.rows.forEach((r, i) => {
    doc.rect(M, y, contentW, rowH).fillAndStroke(i % 2 ? panel : '#fff', line);
    drawRow(cols.map((c) => c.v(r)), y, rowH, { font: 'Helvetica', size, color: ink });
    y += rowH;
  });
  y += 10;

  doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(
    `Total Premium = OD + TP + GST @ ${QUOTE_GST_PERCENT}%. This is a quotation only, not a policy. Final premium and terms are as per the insurer at the time of issue.`,
    M, y, { width: contentW, align: 'center' },
  );
  return finish();
}
