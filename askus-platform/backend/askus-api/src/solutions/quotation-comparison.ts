import { COLORS, factsGrid, letterheadPdf, rupee, titlePill } from './letterhead-pdf';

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


const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB').replace(/\//g, '-') : '—');

/** The quotation grid with everything behind each quote (commission, our margin, grid points): Askus only. */
export function renderQuotationComparisonPdf(ctx: QuotationContext, data: QuotationComparisonData, opts: { customerCopy?: boolean } = {}): Promise<Buffer> {
  if (opts.customerCopy) return renderCustomerQuotePdf(ctx, data);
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

/**
 * The quotation sent to the customer: every insurer already "expanded", as staff see it in the app. Each gets a bar
 * with its name, then OD and TP side by side (premium, GST, total) and the total premium, our discount and what the
 * customer pays. Cover type and IDV, when every insurer has the same, are stated once at the top. Booked-via, OD
 * discount, grid points, commission and our margin never appear.
 */
function renderCustomerQuotePdf(ctx: QuotationContext, data: QuotationComparisonData): Promise<Buffer> {
  const { navy, navyDeep, teal, ink, muted, line, panelStrong, negative } = COLORS;
  const { doc, pageW, top, bottom, margin: M, finish, addPage } = letterheadPdf(true);
  const contentW = pageW - M * 2;
  let y = titlePill(doc, 'MOTOR INSURANCE QUOTATION', top + 12) + 12;
  let pageBottom = bottom;

  const same = <T,>(v: (r: QuoteRow) => T) => {
    const vals = data.rows.map(v);
    return vals.length && vals.every((x) => x === vals[0]) ? vals[0] : undefined;
  };
  const cover = same((r) => (r.policyType ?? '').trim() || undefined);
  const idv = same((r) => r.idv);

  const third = contentW / 3;
  y = factsGrid(doc, M, y, [third * 0.38, third * 0.62, third * 0.38, third * 0.62, third * 0.38, third * 0.62], [
    ['Customer', ctx.customerName || '—', 'Vehicle No.', ctx.vehicleRegNo || '—', 'Quote Date', data.quoteDate || fmtDate(new Date().toISOString())],
    ['Make / Model', ctx.makeModel || '—', 'Reg. Date', fmtDate(ctx.registrationDate), 'Policy Expiry', fmtDate(ctx.expiryDate)],
    ['Cover Type', cover ?? 'See each quote', 'IDV', idv != null ? rupee(idv) : 'See each quote', 'Quotes', String(data.rows.length)],
  ], 20) + 12;

  const barH = 22;
  const lineH = 15;
  const boxHeadH = 16;
  const gap = 12;
  const boxW = (contentW - gap * 2) / 3;

  const box = (x: number, by: number, boxH: number, title: string, rows: [string, string, boolean?][], color = teal) => {
    doc.lineWidth(0.6).rect(x, by, boxW, boxH).strokeColor(line).stroke();
    doc.rect(x, by, boxW, boxHeadH).fill(color);
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#fff').text(title, x, by + 4, { width: boxW, align: 'center' });
    rows.forEach(([label, value, strong], i) => {
      const ry = by + boxHeadH + i * lineH;
      if (strong) doc.rect(x, ry, boxW, lineH).fill(panelStrong);
      const isDiscount = value.startsWith('- ');
      doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(strong ? navy : ink)
        .text(label, x + 8, ry + 4, { width: boxW * 0.6, lineBreak: false });
      doc.fillColor(isDiscount ? negative : strong ? navy : ink)
        .text(value, x + 8, ry + 4, { width: boxW - 16, align: 'right', lineBreak: false });
    });
  };

  data.rows.forEach((r, i) => {
    // A side lists its plain premium, each add-on, GST and the total; the block is as tall as the longer side.
    const odSide = splitAddons(r, 'OD');
    const tpSide = splitAddons(r, 'TP');
    const boxH = boxHeadH + lineH * (3 + Math.max(odSide.addons.length, tpSide.addons.length));
    const blockH = barH + 6 + boxH + 12;
    if (y + blockH > pageBottom - 4) {
      const page = addPage(true);
      y = page.top + 14;
      pageBottom = page.bottom;
    }
    // ── Insurer bar ──
    doc.roundedRect(M, y, contentW, barH, 5).fill(navyDeep);
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#fff').text(`${i + 1}.  ${(r.insurer || '—').toUpperCase()}`, M + 12, y + 6.5, { lineBreak: false });
    // The space between the name and "You Pay" carries the figures a customer compares first.
    const extra = [
      cover ? null : r.policyType?.trim() || null,
      r.idv != null ? `IDV ${rupee(r.idv)}` : null,
      r.policyAmount != null ? `Total Premium ${rupee(r.policyAmount)}` : null,
      r.offer ? `Offer ${rupee(r.offer)}` : null,
    ].filter(Boolean).join('   •   ');
    // Kept clear of the name on the left, however long, and of "You Pay" on the right.
    if (extra) {
      doc.font('Helvetica-Bold').fontSize(10);
      const from = Math.max(M + 150, M + 12 + doc.widthOfString(`${i + 1}.  ${(r.insurer || '—').toUpperCase()}`) + 14);
      doc.font('Helvetica').fontSize(8.5).text(extra, from, y + 7, { width: M + contentW - 125 - from, align: 'center', lineBreak: false, ellipsis: true });
    }
    if (r.payable != null) {
      doc.font('Helvetica-Bold').fontSize(10).text(`You Pay ${rupee(r.payable)}`, M + 12, y + 6.5, { width: contentW - 24, align: 'right', lineBreak: false });
    }
    y += barH + 6;

    // ── OD | TP | totals ──
    const od = r.odPremium ?? 0;
    const tp = r.tpPremium ?? 0;
    const p = quotePremium(r);
    const odGst = Math.round((od * QUOTE_GST_PERCENT) / 100);
    const tpGst = (p?.gst ?? 0) - odGst; // the two sides add up to exactly the GST on the whole premium
    const lines = (s: ReturnType<typeof splitAddons>, gstOn: number): [string, string, boolean?][] => [
      ['Premium', rupee(s.basic)],
      ...s.addons.map((a): [string, string] => [a.label, rupee(a.amount)]),
      [`GST @ ${QUOTE_GST_PERCENT}%`, rupee(gstOn)],
      ['Total incl. GST', rupee(s.total + gstOn), true],
    ];
    box(M, y, boxH, 'OWN DAMAGE (OD)', lines(odSide, odGst));
    box(M + boxW + gap, y, boxH, 'THIRD PARTY (TP)', lines(tpSide, tpGst));
    box(M + (boxW + gap) * 2, y, boxH, 'YOUR PREMIUM', [
      ['Total premium (incl. GST)', money(r.policyAmount)],
      ['Customer discount', r.offer ? `- ${rupee(r.offer)}` : rupee(0)],
      ['You pay', money(r.payable), true],
    ], '#166534');
    y += boxH + 12;
  });

  doc.font('Helvetica').fontSize(7.5).fillColor(muted).text(
    `Total premium = OD + TP + GST @ ${QUOTE_GST_PERCENT}%. This is a quotation only, not a policy. Final premium and terms are as per the insurer at the time of issue.`,
    M, Math.min(y, pageBottom - 14), { width: contentW, align: 'center' },
  );
  return finish();
}
