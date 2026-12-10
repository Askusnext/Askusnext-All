import { COLORS, factsGrid, letterheadPdf, rupee, titlePill } from './letterhead-pdf';
import { computePremiumIntimationTotals, drawPremiumIntimation } from './premium-intimation';

/** One insurer's quote for the vehicle. Every figure is typed in directly: nothing here is derived from another. */
export interface QuoteRow {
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
  commission?: number;
  margin?: number;
  offer?: number;
  payable?: number;
  odDiscount?: number;
  gridPoints?: string;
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
}

const money = (n?: number) => (n != null ? rupee(n) : '—');

/** GST on a motor premium. Policy amount = OD + TP + GST. */
export const QUOTE_GST_PERCENT = 18;

/** Net (OD + TP), GST and total premium of one quote; null when neither OD nor TP is entered. */
export function quotePremium(r: Pick<QuoteRow, 'odPremium' | 'tpPremium'>) {
  if (r.odPremium == null && r.tpPremium == null) return null;
  const net = (r.odPremium ?? 0) + (r.tpPremium ?? 0);
  const gst = Math.round((net * QUOTE_GST_PERCENT) / 100);
  return { net, gst, total: net + gst };
}

/**
 * Works out every figure that follows from others, rather than trusting the client's (the web app does the same):
 * - Total premium = OD + TP + GST
 * - Total commission = OD premium × OD commission % + TP premium × TP commission % (on premium before GST)
 * - Customer discount (offer) = total commission − our margin (never below 0)
 * - Customer pays (payable) = total premium − customer discount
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

export function withQuoteCalculations(data: QuotationComparisonData): QuotationComparisonData {
  return { ...data, rows: data.rows.map(calcQuote) };
}

type Col = { t: string; w: number; a: 'left' | 'right' | 'center'; v: (r: QuoteRow) => string };
const odDisc = (r: QuoteRow) => (r.odDiscount != null ? `${r.odDiscount}%` : '—');
const commPct = (r: QuoteRow) =>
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

/**
 * The sheet sent to the customer: exactly these columns, in this order. Grid points, commission and our margin
 * never appear on it.
 */
const CUSTOMER_COLS: Col[] = [
  { t: 'Insurer', w: 0.14, a: 'left', v: (r) => r.insurer || '—' },
  { t: 'Booked Via', w: 0.08, a: 'left', v: (r) => r.partner || '—' },
  { t: 'Cover Type', w: 0.12, a: 'left', v: (r) => r.policyType || '—' },
  { t: 'IDV (Rs.)', w: 0.09, a: 'right', v: (r) => money(r.idv) },
  { t: 'OD Premium (Rs.)', w: 0.1, a: 'right', v: (r) => money(r.odPremium) },
  { t: 'OD Discount (%)', w: 0.08, a: 'right', v: odDisc },
  { t: 'TP Premium (Rs.)', w: 0.1, a: 'right', v: (r) => money(r.tpPremium) },
  { t: 'Total Premium (Rs.)', w: 0.1, a: 'right', v: (r) => money(r.policyAmount) },
  { t: 'Customer Discount (Rs.)', w: 0.1, a: 'right', v: (r) => money(r.offer) },
  { t: 'Customer Pays (Rs.)', w: 0.09, a: 'right', v: (r) => money(r.payable) },
];

/**
 * The quotation grid: every insurer side by side. Askus's copy has the commission, our margin and grid points behind each
 * quote; the customer's copy leaves those out and shows the OD / TP / GST make-up of each premium.
 */
export function renderQuotationComparisonPdf(ctx: QuotationContext, data: QuotationComparisonData, opts: { customerCopy?: boolean } = {}): Promise<Buffer> {
  const { teal, ink, muted, line, panel } = COLORS;
  const { doc, pageW, top, margin: M, finish, addPage } = letterheadPdf(true);
  // pdfkit has this (a link target on the current page), but its type definitions leave it out.
  const destination = (name: string) => (doc as unknown as { addNamedDestination(n: string): void }).addNamedDestination(name);
  const contentW = pageW - M * 2;
  let y = titlePill(doc, 'MOTOR INSURANCE QUOTATION', top + 14) + 14;

  const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB').replace(/\//g, '-') : '—');
  const third = contentW / 3;
  y = factsGrid(doc, M, y, [third * 0.38, third * 0.62, third * 0.38, third * 0.62, third * 0.38, third * 0.62], [
    ['Customer', ctx.customerName || '—', 'Vehicle No.', ctx.vehicleRegNo || '—', 'Date', data.quoteDate || fmtDate(new Date().toISOString())],
    ['Make / Model', ctx.makeModel || '—', 'Reg. Date', fmtDate(ctx.registrationDate), 'Expiry Date', fmtDate(ctx.expiryDate)],
    ['SC/CC/GVW', data.ccGvw || '—', '', '', '', ''],
  ], 20) + 14;

  const cols = (opts.customerCopy ? CUSTOMER_COLS : ASKUS_COLS).map((c) => ({ ...c, w: c.w * contentW }));
  const headH = 28;
  const rowH = 17;
  const size = opts.customerCopy ? 8 : 7;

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

  // In the customer's copy each row is a link to that insurer's own page, with the full premium details.
  if (opts.customerCopy) destination('summary');
  data.rows.forEach((r, i) => {
    doc.rect(M, y, contentW, rowH).fillAndStroke(i % 2 ? panel : '#fff', line);
    // The customer's copy draws the insurer itself below, as a link.
    drawRow(cols.map((c, ci) => (opts.customerCopy && ci === 0 ? '' : c.v(r))), y, rowH, { font: 'Helvetica', size, color: ink });
    if (opts.customerCopy) {
      doc.font('Helvetica-Bold').fontSize(size).fillColor(COLORS.navy)
        .text(r.insurer || '—', M + 4, y + (rowH - size) / 2, { width: cols[0].w - 8, lineBreak: false, ellipsis: true, underline: true });
      doc.goTo(M, y, contentW, rowH, `quote-${i}`);
    }
    y += rowH;
  });
  y += 10;

  doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(
    `${opts.customerCopy ? 'Click an insurer to see its full premium details. ' : ''}Total Premium = OD + TP + GST @ ${QUOTE_GST_PERCENT}%. This is a quotation only, not a policy. Final premium and terms are as per the insurer at the time of issue.`,
    M, y, { width: contentW, align: 'center' },
  );

  if (opts.customerCopy) data.rows.forEach((r, i) => drawInsurerPage(r, i));
  return finish();

  /** One insurer's full details, in the Premium Intimation layout, with a link back to the summary. */
  function drawInsurerPage(r: QuoteRow, i: number) {
    const page = addPage(false);
    destination(`quote-${i}`);
    const back = '< Back to all quotes';
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(COLORS.navy);
    const backW = doc.widthOfString(back);
    doc.text(back, page.pageW - M - backW, page.top + 4, { underline: true });
    doc.goTo(page.pageW - M - backW, page.top + 2, backW, 14, 'summary');

    const od = r.odPremium ?? 0;
    const tp = r.tpPremium ?? 0;
    const piData = {
      odRows: [{ label: 'Own Damage premium', amount: od }],
      tpRows: [{ label: 'Third Party premium', amount: tp }],
      gstPercent: QUOTE_GST_PERCENT,
    };
    drawPremiumIntimation(doc, page.pageW, page.top, M,
      { insuredName: ctx.customerName, vehicleRegNo: ctx.vehicleRegNo, policyTypeLabel: r.policyType ?? '', totalIdv: r.idv ?? null },
      piData, computePremiumIntimationTotals(piData), {
        customerCopy: true,
        hideNotice: true,
        title: `QUOTE ${i + 1} OF ${data.rows.length}  •  ${(r.insurer || 'INSURER').toUpperCase()}`,
        facts: [
          ['Insured Name', ctx.customerName || '—', 'Insurer', r.insurer || '—'],
          ['Make / Model', ctx.makeModel || '—', 'Cover Type', r.policyType || '—'],
          ['Booked Via', r.partner || '—', 'Total IDV', r.idv ? rupee(r.idv) : '—'],
          ['OD Discount', r.odDiscount != null ? `${r.odDiscount}%` : '—', 'Quote Date', data.quoteDate || '—'],
        ],
        youPay: r.offer != null && r.payable != null ? { discount: r.offer, pays: r.payable } : undefined,
      });
  }
}
