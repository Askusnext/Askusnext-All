import { COLORS, factsGrid, letterheadPdf, rupee, titlePill } from './letterhead-pdf';

/** One insurer's quote for the vehicle. Every figure is typed in directly: nothing here is derived from another. */
export interface QuoteRow {
  insurer: string;
  partner?: string;
  policyType?: string;
  idv?: number;
  policyAmount?: number;
  percentage?: string;
  commission?: number;
  margin?: number;
  offer?: number;
  payable?: number;
  odDiscount?: number;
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

/** The quotation comparison grid: every insurer side by side, same columns staff use on the comparison sheet. */
export function renderQuotationComparisonPdf(ctx: QuotationContext, data: QuotationComparisonData): Promise<Buffer> {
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

  const cols = [
    { t: 'Insurance Company', w: 0.14, a: 'left' as const },
    { t: 'Partners', w: 0.1, a: 'left' as const },
    { t: 'Policy Type', w: 0.1, a: 'left' as const },
    { t: 'IDV', w: 0.09, a: 'right' as const },
    { t: 'Policy Amount', w: 0.1, a: 'right' as const },
    { t: 'Percentage', w: 0.1, a: 'center' as const },
    { t: 'Commission (Rs.)', w: 0.09, a: 'right' as const },
    { t: 'Margin (Rs.)', w: 0.09, a: 'right' as const },
    { t: 'Offer (Rs.)', w: 0.09, a: 'right' as const },
    { t: 'Payable (Rs.)', w: 0.09, a: 'right' as const },
    { t: 'OD Discount', w: 0.08, a: 'right' as const },
  ].map((c) => ({ ...c, w: c.w * contentW }));
  const headH = 26;
  const rowH = 20;

  const drawRow = (cells: string[], ry: number, h: number, opts: { font: string; size: number; color: string }) => {
    let x = M;
    cols.forEach((c, i) => {
      doc.font(opts.font).fontSize(opts.size).fillColor(opts.color)
        .text(cells[i], x + 5, ry + (h - opts.size) / 2, { width: c.w - 10, align: c.a, lineBreak: false, ellipsis: true });
      x += c.w;
    });
  };

  doc.rect(M, y, contentW, headH).fill(teal);
  drawRow(cols.map((c) => c.t), y, headH, { font: 'Helvetica-Bold', size: 8, color: '#fff' });
  y += headH;

  data.rows.forEach((r, i) => {
    doc.rect(M, y, contentW, rowH).fillAndStroke(i % 2 ? panel : '#fff', line);
    drawRow([
      r.insurer || '—', r.partner || '—', r.policyType || '—', money(r.idv), money(r.policyAmount),
      r.percentage || '—', money(r.commission), money(r.margin), money(r.offer), money(r.payable),
      r.odDiscount != null ? `${r.odDiscount}%` : '—',
    ], y, rowH, { font: 'Helvetica', size: 8, color: ink });
    y += rowH;
  });
  y += 10;

  doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(
    'This is a quotation only, not a policy. Final premium and terms are as per the insurer at the time of issue.',
    M, y, { width: contentW, align: 'center' },
  );

  return finish();
}
