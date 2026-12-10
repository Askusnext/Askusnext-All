import { COLORS, factsGrid, letterheadPdf, rupee, titlePill } from './letterhead-pdf';

/** One editable line of the Own Damage / Third Party breakdown; a negative amount is a deduction (e.g. NCB). */
export interface PremiumIntimationLine {
  label: string;
  amount: number;
}

/** What staff fill in on an Insurance work item to produce its Premium Intimation document. */
export interface PremiumIntimationData {
  zone?: string;
  capacitySpecs?: string;
  quoteRefNo?: string;
  asOnDate?: string;
  planYears?: number;
  vehicleAgeYears?: number;
  intermediary?: string;
  odRows: PremiumIntimationLine[];
  tpRows: PremiumIntimationLine[];
  gstPercent: number;
}

export interface PremiumIntimationTotals {
  odTotal: number;
  tpTotal: number;
  netPremium: number;
  gstAmount: number;
  totalPayable: number;
}

/** What comes from the work item itself, not typed by staff. */
export interface PremiumIntimationContext {
  insuredName: string;
  vehicleRegNo: string;
  policyTypeLabel: string;
  totalIdv?: number | null;
  fuelType?: string | null;
}

const sumLines = (rows: PremiumIntimationLine[] | undefined) => (rows ?? []).reduce((s, r) => s + (Number(r.amount) || 0), 0);

export function computePremiumIntimationTotals(d: Pick<PremiumIntimationData, 'odRows' | 'tpRows' | 'gstPercent'>): PremiumIntimationTotals {
  const odTotal = sumLines(d.odRows);
  const tpTotal = sumLines(d.tpRows);
  const netPremium = odTotal + tpTotal;
  const gstAmount = Math.round((netPremium * (Number(d.gstPercent) || 0)) / 100);
  return { odTotal, tpTotal, netPremium, gstAmount, totalPayable: netPremium + gstAmount };
}

const signedRupee = (n: number) => (n < 0 ? `- ${rupee(Math.abs(n))}` : rupee(n));

export interface PremiumIntimationDrawOpts {
  /** Leave out the line-by-line OD/TP breakdown and show only each side's total. */
  customerCopy?: boolean;
  /** Replaces "PREMIUM INTIMATION • PRIVATE CAR". */
  title?: string;
  /** Replaces the four rows of label/value pairs under the title. */
  facts?: string[][];
  /** After the total premium: the discount Askus gives and what the customer finally pays. */
  youPay?: { discount: number; pays: number };
  /** Leave out the "quotation only" notice (to make room; the disclaimer at the bottom says the same). */
  hideNotice?: boolean;
}

/**
 * Renders the branded Premium Intimation document for one Insurance work item. The customer copy leaves out the
 * line-by-line OD/TP breakdown and shows only each side's total; Askus's own copy shows every line.
 */
export function renderPremiumIntimationPdf(
  ctx: PremiumIntimationContext, data: PremiumIntimationData, totals: PremiumIntimationTotals, opts: { customerCopy?: boolean } = {},
): Promise<Buffer> {
  const { doc, pageW, top, margin, finish } = letterheadPdf();
  drawPremiumIntimation(doc, pageW, top, margin, ctx, data, totals, opts);
  return finish();
}

/** Draws one Premium Intimation page body (plate, facts, OD/TP, GST, totals) on the current letterhead page. */
export function drawPremiumIntimation(
  doc: PDFKit.PDFDocument, pageW: number, top: number, M: number,
  ctx: PremiumIntimationContext, data: PremiumIntimationData, totals: PremiumIntimationTotals, opts: PremiumIntimationDrawOpts = {},
) {
  const { navy, navyDeep, teal, gold, ink, muted, line, panel, panelStrong, amberBg, amberBorder, amberText, negative } = COLORS;
  const contentW = pageW - M * 2;
  let y = top + 18;

  // ── Vehicle registration plate ──────────────────────────────────────────
  doc.font('Helvetica-Bold').fontSize(16);
  const plateText = ctx.vehicleRegNo || '—';
  const plateTextW = doc.widthOfString(plateText, { characterSpacing: 2 });
  const indW = 30;
  const plateInnerW = indW + 10 + plateTextW + 24;
  const plateH = 30;
  const plateX = (pageW - plateInnerW) / 2;
  doc.lineWidth(1.4).strokeColor(ink).roundedRect(plateX, y, plateInnerW, plateH, 4).stroke();
  doc.roundedRect(plateX + 6, y + 5, indW, plateH - 10, 3).fillAndStroke('#fff', ink);
  doc.font('Helvetica-Bold').fontSize(6).fillColor(navy).text('IND', plateX + 6, y + plateH / 2 - 3, { width: indW, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(16).fillColor(ink).text(plateText, plateX + indW + 14, y + 7, { characterSpacing: 2 });
  y += plateH + 16;

  y = titlePill(doc, opts.title ?? 'PREMIUM INTIMATION  •  PRIVATE CAR', y) + 18;

  const asOn = data.asOnDate
    ? `${data.asOnDate}, for ${data.planYears ?? 1} Yr${(data.planYears ?? 1) > 1 ? 's' : ''}${data.vehicleAgeYears != null ? `, Age: ${data.vehicleAgeYears} Yrs` : ''}`
    : '—';
  y = factsGrid(doc, M, y, [contentW * 0.2, contentW * 0.27, contentW * 0.17, contentW * 0.36], opts.facts ?? [
    ['Insured Name', ctx.insuredName || '—', 'Quote / Ref No.', data.quoteRefNo || 'NA'],
    ['Zone', data.zone || '—', 'Policy Type', ctx.policyTypeLabel || '—'],
    ['Capacity / Specs', data.capacitySpecs || '—', 'Total IDV', ctx.totalIdv ? rupee(ctx.totalIdv) : '—'],
    ['Fuel Type', ctx.fuelType || '—', 'As on', asOn],
  ], 26) + 16;

  // ── Quotation-only notice ───────────────────────────────────────────────
  if (!opts.hideNotice) {
    const noticeH = 28;
    doc.roundedRect(M, y, contentW, noticeH, 6).fillAndStroke(amberBg, amberBorder);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(amberText).text('THIS IS A QUOTATION ONLY, NOT A POLICY CERTIFICATE', M + 14, y + 9);
    if (data.intermediary) {
      const label = `Intermediary: ${data.intermediary}`;
      doc.text(label, M + contentW - doc.widthOfString(label) - 14, y + 9);
    }
    y += noticeH + 16;
  }

  // ── OD / TP twin tables ─────────────────────────────────────────────────
  const gap = 14;
  const tblW = (contentW - gap) / 2;
  const tblHeadH = 22;
  const lineH = 18;
  const totalRowH = 22;
  const odRows = opts.customerCopy ? [] : data.odRows ?? [];
  const tpRows = opts.customerCopy ? [] : data.tpRows ?? [];
  const maxRows = opts.customerCopy ? 0 : Math.max(odRows.length, tpRows.length, 1);
  const tblH = tblHeadH + maxRows * lineH + totalRowH;

  const drawTable = (x: number, title: string, rows: PremiumIntimationLine[], total: number, totalLabel: string) => {
    doc.rect(x, y, tblW, tblH).strokeColor(line).lineWidth(0.6).stroke();
    doc.rect(x, y, tblW, tblHeadH).fill(teal);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#fff').text(title, x, y + 6, { width: tblW, align: 'center' });
    let ry = y + tblHeadH;
    rows.forEach((r) => {
      doc.moveTo(x, ry).lineTo(x + tblW, ry).strokeColor(line).lineWidth(0.4).stroke();
      doc.font('Helvetica').fontSize(8.5).fillColor(ink).text(r.label, x + 10, ry + 5, { width: tblW * 0.62 });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(r.amount < 0 ? negative : ink)
        .text(signedRupee(r.amount), x + 10, ry + 5, { width: tblW - 20, align: 'right' });
      ry += lineH;
    });
    ry += (maxRows - rows.length) * lineH;
    doc.rect(x, ry, tblW, totalRowH).fillAndStroke(panelStrong, teal);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor(navy).text(totalLabel, x + 10, ry + 6, { width: tblW * 0.6 });
    doc.text(rupee(total), x + 10, ry + 6, { width: tblW - 20, align: 'right' });
  };

  drawTable(M, 'OWN DAMAGE (OD)', odRows, totals.odTotal, 'Total OD Premium');
  drawTable(M + tblW + gap, 'THIRD PARTY (TP)', tpRows, totals.tpTotal, 'Total TP Premium');
  y += tblH + 16;

  // ── Net premium / GST row ───────────────────────────────────────────────
  const netH = 30;
  doc.rect(M, y, contentW, netH).fillAndStroke(panel, line);
  doc.font('Helvetica-Bold').fontSize(10).fillColor(ink).text(`Net Premium (OD + TP) : ${rupee(totals.netPremium)}`, M + 16, y + 9);
  const gstLabel = `GST @ ${data.gstPercent}% : ${rupee(totals.gstAmount)}`;
  doc.text(gstLabel, M + contentW - doc.widthOfString(gstLabel) - 16, y + 9);
  y += netH + 14;

  // ── Total payable banner ─────────────────────────────────────────────────
  const payH = 44;
  doc.roundedRect(M, y, contentW, payH, 10).fill(navyDeep);
  doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#fff').text('Total Premium Payable (Incl. GST)', M + 18, y + 15);
  const chipText = rupee(totals.totalPayable);
  doc.fontSize(15);
  const chipW = doc.widthOfString(chipText) + 28;
  const chipH = 28;
  doc.roundedRect(M + contentW - chipW - 16, y + (payH - chipH) / 2, chipW, chipH, 6).fill(gold);
  doc.fillColor('#3a2400').text(chipText, M + contentW - chipW - 16, y + (payH - chipH) / 2 + 7, { width: chipW, align: 'center' });
  y += payH + 14;

  // ── Askus discount and what the customer finally pays ───────────────────
  if (opts.youPay) {
    doc.roundedRect(M, y, contentW, payH, 10).fill('#166534');
    doc.font('Helvetica-Bold').fontSize(12.5).fillColor('#fff').text('You Pay', M + 18, y + 9);
    doc.font('Helvetica').fontSize(8.5).text(`after Askus discount of ${rupee(opts.youPay.discount)}`, M + 18, y + 26);
    const paysText = rupee(opts.youPay.pays);
    doc.fontSize(15);
    const paysW = doc.widthOfString(paysText) + 28;
    doc.roundedRect(M + contentW - paysW - 16, y + (payH - chipH) / 2, paysW, chipH, 6).fill(gold);
    doc.fillColor('#3a2400').text(paysText, M + contentW - paysW - 16, y + (payH - chipH) / 2 + 7, { width: paysW, align: 'center' });
    y += payH + 14;
  }

  doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(
    'Disclaimer: This is indicative premium intimation only; not a contract and creates no liability. In any dispute, only the official Policy Wordings shall strictly prevail.',
    M, y, { width: contentW, align: 'center' },
  );
  return y;
}
