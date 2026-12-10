import { COLORS, factsGrid, letterheadPdf, rupee, titlePill } from './letterhead-pdf';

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

/** Whenever OD or TP is given, the policy amount is worked out from them rather than trusted from the client. */
export function withPolicyAmounts(data: QuotationComparisonData): QuotationComparisonData {
  return { ...data, rows: data.rows.map((r) => { const p = quotePremium(r); return p ? { ...r, policyAmount: p.total } : r; }) };
}

type Col = { t: string; w: number; a: 'left' | 'right' | 'center'; v: (r: QuoteRow) => string };
const odDisc = (r: QuoteRow) => (r.odDiscount != null ? `${r.odDiscount}%` : '—');

// Widths are shares of the content width and add up to exactly 1, so the last column stays on the page.
const ASKUS_COLS: Col[] = [
  { t: 'Insurance Company', w: 0.11, a: 'left', v: (r) => r.insurer || '—' },
  { t: 'Partners', w: 0.07, a: 'left', v: (r) => r.partner || '—' },
  { t: 'Policy Type', w: 0.08, a: 'left', v: (r) => r.policyType || '—' },
  { t: 'IDV', w: 0.07, a: 'right', v: (r) => money(r.idv) },
  { t: 'OD', w: 0.07, a: 'right', v: (r) => money(r.odPremium) },
  { t: 'TP', w: 0.07, a: 'right', v: (r) => money(r.tpPremium) },
  { t: 'Policy Amount', w: 0.08, a: 'right', v: (r) => money(r.policyAmount) },
  { t: 'Percentage', w: 0.09, a: 'center', v: (r) => r.percentage || '—' },
  { t: 'Commission', w: 0.07, a: 'right', v: (r) => money(r.commission) },
  { t: 'Margin', w: 0.06, a: 'right', v: (r) => money(r.margin) },
  { t: 'Offer', w: 0.06, a: 'right', v: (r) => money(r.offer) },
  { t: 'Payable', w: 0.07, a: 'right', v: (r) => money(r.payable) },
  { t: 'OD Disc. / Grid', w: 0.1, a: 'right', v: (r) => [r.odDiscount != null ? `${r.odDiscount}%` : null, r.gridPoints?.trim() || null].filter(Boolean).join(' / ') || '—' },
];

/** What the customer sees: no percentage, commission, margin or grid points; OD, TP and GST spelled out instead. */
const CUSTOMER_COLS: Col[] = [
  { t: 'Insurance Company', w: 0.13, a: 'left', v: (r) => r.insurer || '—' },
  { t: 'Partners', w: 0.08, a: 'left', v: (r) => r.partner || '—' },
  { t: 'Policy Type', w: 0.1, a: 'left', v: (r) => r.policyType || '—' },
  { t: 'IDV', w: 0.08, a: 'right', v: (r) => money(r.idv) },
  { t: 'OD Premium', w: 0.08, a: 'right', v: (r) => money(r.odPremium) },
  { t: 'TP Premium', w: 0.08, a: 'right', v: (r) => money(r.tpPremium) },
  { t: `GST ${QUOTE_GST_PERCENT}%`, w: 0.08, a: 'right', v: (r) => money(quotePremium(r)?.gst) },
  { t: 'Total Premium', w: 0.1, a: 'right', v: (r) => money(r.policyAmount) },
  { t: 'Offer', w: 0.08, a: 'right', v: (r) => money(r.offer) },
  { t: 'Payable', w: 0.1, a: 'right', v: (r) => money(r.payable) },
  { t: 'OD Discount', w: 0.09, a: 'right', v: odDisc },
];

/**
 * The quotation grid: every insurer side by side. Askus's copy has the commission, margin and grid points behind each
 * quote; the customer's copy leaves those out and shows the OD / TP / GST make-up of each premium.
 */
export function renderQuotationComparisonPdf(ctx: QuotationContext, data: QuotationComparisonData, opts: { customerCopy?: boolean } = {}): Promise<Buffer> {
  const { teal, ink, muted, line, panel } = COLORS;
  const { doc, pageW, top, margin: M, finish } = letterheadPdf(true);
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
  const headH = 26;
  const rowH = 17;
  const size = opts.customerCopy ? 8 : 7.5;

  const drawRow = (cells: string[], ry: number, h: number, o: { font: string; size: number; color: string }) => {
    let x = M;
    cols.forEach((c, i) => {
      doc.font(o.font).fontSize(o.size).fillColor(o.color)
        .text(cells[i], x + 4, ry + (h - o.size) / 2, { width: c.w - 8, align: c.a, lineBreak: false, ellipsis: true });
      x += c.w;
    });
  };

  doc.rect(M, y, contentW, headH).fill(teal);
  drawRow(cols.map((c) => c.t), y, headH, { font: 'Helvetica-Bold', size, color: '#fff' });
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
