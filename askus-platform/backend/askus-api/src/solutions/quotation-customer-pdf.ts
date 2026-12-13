import PDFDocument from 'pdfkit';
import { join } from 'path';
import { COLORS, rupee } from './letterhead-pdf';
import type { QuotationComparisonData, QuotationContext, QuoteRow } from './quotation-comparison';

/**
 * The customer's quotation as an A4 sheet that looks like the web page behind the link: letterhead, number plate,
 * facts, then one line per insurer, all inside a frame so nothing runs off the paper when printed. Only customer
 * figures are used: no booked-via, OD discount, grid points, commission or margin.
 */
const BRAND = join(__dirname, '..', 'assets', 'branding');
const FRAME = 24;
const HEADER_RATIO = 188 / 853;
const FOOTER_RATIO = 230 / 853;
/** The whole sheet is set in bold: it is read on phones and from printouts. */
const BOLD = 'Helvetica-Bold';

const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
const titleCase = (s: string) => s.replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
const payable = (r: QuoteRow) => r.payable ?? r.policyAmount;

/** OD and TP with their GST, which add up to the GST on the whole premium, plus any add-ons by name. */
function detail(r: QuoteRow, gstPercent: number) {
  const od = r.odPremium ?? 0;
  const tp = r.tpPremium ?? 0;
  const odGst = Math.round((od * gstPercent) / 100);
  const tpGst = Math.round(((od + tp) * gstPercent) / 100) - odGst;
  return [
    r.odPremium != null || r.tpPremium != null ? `OD ${rupee(od + odGst)}   •   TP ${rupee(tp + tpGst)} (incl. GST)` : null,
    r.addons?.length ? `Add-ons: ${r.addons.map((a) => `${a.label} ${rupee(a.amount)}`).join(', ')}` : null,
  ].filter(Boolean).join('   •   ');
}

export function renderCustomerQuotePdf(ctx: QuotationContext, data: QuotationComparisonData, gstPercent: number, webUrl?: string | null): Promise<Buffer> {
  const { navy, teal, ink, muted, line, panelStrong, negative } = COLORS;
  const green = '#166534';
  const doc = new PDFDocument({ size: 'A4', margin: 0 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageW = doc.page.width;
  const frameW = pageW - FRAME * 2;
  const frameBottom = doc.page.height - FRAME;
  const x0 = FRAME + 20;
  const w = frameW - 40;
  const text = (s: string, x: number, y: number, o: { width: number; size?: number; color?: string; align?: 'left' | 'right' | 'center' }) =>
    doc.font(BOLD).fontSize(o.size ?? 8.5).fillColor(o.color ?? ink)
      .text(s, x, y, { width: o.width, align: o.align ?? 'left', lineBreak: false, ellipsis: true, height: (o.size ?? 8.5) * 1.4 });

  /** The frame and letterhead of one page; returns where content starts. */
  const openPage = () => {
    const h = frameW * HEADER_RATIO;
    doc.image(join(BRAND, 'header.png'), FRAME + 1, FRAME + 1, { width: frameW - 2, height: h });
    return FRAME + h + 10;
  };
  /** Footer at the bottom of the frame, then the border over everything. */
  const closePage = (footerH: number) => {
    const fw = Math.min(frameW - 2, footerH / FOOTER_RATIO);
    doc.image(join(BRAND, 'footer.png'), FRAME + (frameW - fw) / 2, frameBottom - 1 - fw * FOOTER_RATIO, { width: fw, height: fw * FOOTER_RATIO });
    doc.lineWidth(0.8).roundedRect(FRAME, FRAME, frameW, frameBottom - FRAME, 12).strokeColor(line).stroke();
  };

  let y = openPage();

  // ── Number plate ──
  const plateW = 210;
  const plateX = (pageW - plateW) / 2;
  doc.lineWidth(2).roundedRect(plateX, y, plateW, 36, 6).strokeColor(navy).stroke();
  doc.circle(plateX + 24, y + 18, 9).fill(navy);
  text('IND', plateX + 14, y + 15, { width: 20, size: 6, color: '#fff', align: 'center' });
  doc.font(BOLD).fontSize(17).fillColor(ink)
    .text(ctx.vehicleRegNo || '—', plateX + 38, y + 11, { width: plateW - 46, align: 'center', lineBreak: false, characterSpacing: 2 });
  doc.lineWidth(1.4).strokeColor(teal).moveTo(x0 + 20, y + 18).lineTo(plateX - 14, y + 18).stroke()
    .moveTo(plateX + plateW + 14, y + 18).lineTo(x0 + w - 20, y + 18).stroke();
  y += 46;

  // ── Title pill ──
  const title = 'MOTOR INSURANCE QUOTATION';
  doc.font(BOLD).fontSize(9.5);
  const pillW = doc.widthOfString(title) + 40;
  doc.roundedRect((pageW - pillW) / 2, y, pillW, 22, 11).fill(navy);
  text(title, (pageW - pillW) / 2, y + 7, { width: pillW, size: 9.5, color: '#fff', align: 'center' });
  y += 34;

  // ── Facts, two to a line ──
  const same = <T,>(v: (r: QuoteRow) => T) => {
    const vals = data.rows.map(v);
    return vals.every((x) => x === vals[0]) ? vals[0] : undefined;
  };
  const cover = same((r) => r.policyType?.trim() || undefined);
  const idv = same((r) => r.idv);
  const facts: [string, string][] = [
    ['Insured Name', ctx.customerName || '—'], ['Make / Model', ctx.makeModel || '—'],
    ['Policy Type', cover ?? 'See each company'], ['IDV', idv != null ? rupee(idv) : 'See each company'],
    ['Fuel Type', ctx.fuelType || '—'], ['SC / CC / GVW', data.ccGvw || '—'],
    ['Previous Expiry', fmtDate(ctx.expiryDate)], ['Quote Date', data.quoteDate || fmtDate(new Date().toISOString())],
  ];
  const half = (w - 16) / 2;
  facts.forEach(([label, value], i) => {
    const x = x0 + (i % 2) * (half + 16);
    const fy = y + Math.floor(i / 2) * 19;
    text(label, x, fy + 5, { width: half * 0.4, color: muted });
    text(value, x + half * 0.4, fy + 5, { width: half * 0.6, align: 'right' });
    doc.lineWidth(0.5).strokeColor(line).moveTo(x, fy + 18).lineTo(x + half, fy + 18).stroke();
  });
  y += 4 * 19 + 10;

  text(`${data.rows.length} quotation${data.rows.length === 1 ? '' : 's'}.${webUrl ? ' Tap a company to open it online and pay.' : ''}`, x0, y, { width: w, color: muted });
  if (webUrl) doc.link(x0, y - 2, w, 14, webUrl);
  y += 16;

  // ── One line per insurer ──
  const gap = 6;
  const disclaimerH = 20;
  const fullFooter = (frameW - 2) * FOOTER_RATIO;
  const smallFooter = 80;
  data.rows.forEach((r, i) => {
    // Many add-ons wrap onto further lines rather than being cut off, and the line grows with them.
    const more = detail(r, gstPercent);
    doc.font(BOLD).fontSize(7.2);
    const cardH = 43 + Math.max(9, doc.heightOfString(more, { width: w - 20 }));
    // The footer gives up height before a line is pushed to a second page.
    if (y + cardH > frameBottom - smallFooter - disclaimerH) {
      closePage(smallFooter);
      doc.addPage({ size: 'A4', margin: 0 });
      y = openPage();
    }
    doc.lineWidth(0.7).roundedRect(x0, y, w, cardH, 8).strokeColor(line).stroke();
    doc.circle(x0 + 16, y + 18, 7.5).fill(teal);
    doc.lineWidth(1.4).strokeColor('#fff').moveTo(x0 + 12.5, y + 18).lineTo(x0 + 19.5, y + 18).stroke()
      .moveTo(x0 + 16, y + 14.5).lineTo(x0 + 16, y + 21.5).stroke();
    const own = cover ? null : r.policyType?.trim() || null;
    // The four figures take the right side; a long company name is set smaller so that it still shows in full.
    const nameW = w - 30 - 316;
    const name = titleCase(r.insurer || '—');
    let size = 10;
    doc.font(BOLD).fontSize(size);
    while (size > 7 && doc.widthOfString(name) > nameW) doc.fontSize((size -= 0.5));
    text(name, x0 + 30, y + (own ? 8 : 13), { width: nameW, size, color: navy });
    if (own) text(own, x0 + 30, y + 22, { width: nameW, size: 7.5, color: muted });

    const figure = (label: string, value: string, right: number, width: number, color: string, size: number) => {
      text(label, right - width, y + 7, { width, size: 6.5, color: muted, align: 'right' });
      text(value, right - width, y + 17, { width, size, color, align: 'right' });
    };
    const right = x0 + w - 10;
    figure('You pay', payable(r) != null ? rupee(payable(r) as number) : '—', right, 78, green, 11.5);
    if (r.offer) figure('Discount', `- ${rupee(r.offer)}`, right - 82, 60, negative, 9);
    if (r.policyAmount != null) figure('Total premium (incl. GST)', rupee(r.policyAmount), right - 148, 96, navy, 9);
    if (r.idv != null) figure('IDV', rupee(r.idv), right - 250, 66, navy, 9);

    doc.rect(x0 + 1, y + 34, w - 2, 0.6).fill(panelStrong);
    doc.font(BOLD).fontSize(7.2).fillColor(muted).text(more, x0 + 10, y + 40, { width: w - 20 });
    if (webUrl) doc.link(x0, y, w, cardH, `${webUrl}?open=${i}`);
    y += cardH + gap;
  });

  text('This is a quotation only, not a policy certificate. Final premium and terms are as per the insurer at the time of issue.',
    x0, y + 4, { width: w, size: 7, color: muted, align: 'center' });
  closePage(Math.max(smallFooter, Math.min(fullFooter, frameBottom - (y + disclaimerH))));
  doc.end();
  return done;
}
