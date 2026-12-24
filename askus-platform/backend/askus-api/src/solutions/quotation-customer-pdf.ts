import PDFDocument from 'pdfkit';
import { join } from 'path';
import { COLORS } from './letterhead-pdf';
import { quoteSections } from './quote-sections';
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

const digits = (n: number) => Math.round(n).toLocaleString('en-IN');

/** How wide `money` will draw: an optional sign, the rupee sign and the digits. */
function moneyWidth(doc: PDFKit.PDFDocument, n: number, size: number, sign = '') {
  doc.font(BOLD).fontSize(size);
  return (sign ? doc.widthOfString(`${sign} `) : 0) + size * 0.68 + doc.widthOfString(digits(n));
}

/**
 * An amount ending at `right`, written as on the web page. The PDF's built-in fonts have no ₹, so the sign is drawn:
 * two bars, the bowl and the stroke to the lower right.
 */
function money(doc: PDFKit.PDFDocument, n: number, right: number, y: number, size: number, color: string, sign = '') {
  let x = right - moneyWidth(doc, n, size, sign);
  if (sign) {
    doc.fillColor(color).text(sign, x, y, { lineBreak: false });
    x += doc.widthOfString(`${sign} `);
  }
  const w = size * 0.52;
  const top = y + size * 0.04;
  const h = size * 0.7;
  doc.save().lineWidth(size * 0.11).strokeColor(color).lineCap('butt').lineJoin('miter')
    .moveTo(x, top).lineTo(x + w, top).stroke()
    .moveTo(x, top + h * 0.27).lineTo(x + w, top + h * 0.27).stroke()
    .moveTo(x + w * 0.2, top).bezierCurveTo(x + w * 0.95, top, x + w * 0.95, top + h * 0.54, x + w * 0.2, top + h * 0.54)
    .lineTo(x, top + h * 0.54).lineTo(x + w * 0.72, top + h).stroke()
    .restore();
  doc.font(BOLD).fontSize(size).fillColor(color).text(digits(n), x + size * 0.68, y, { lineBreak: false });
}

export function renderCustomerQuotePdf(ctx: QuotationContext, data: QuotationComparisonData, webUrl?: string | null, upi = false, gateway = false): Promise<Buffer> {
  const { navy, teal, ink, muted, line, negative } = COLORS;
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
    ['Policy Type', cover ?? 'See each company'], ['IDV', idv != null ? '' : 'See each company'],
    ['Fuel Type', ctx.fuelType || '—'], ['SC / CC / GVW', data.ccGvw || '—'],
    ['Previous Expiry', fmtDate(ctx.expiryDate)], ['Quote Date', data.quoteDate || fmtDate(new Date().toISOString())],
  ];
  const half = (w - 16) / 2;
  facts.forEach(([label, value], i) => {
    const x = x0 + (i % 2) * (half + 16);
    const fy = y + Math.floor(i / 2) * 19;
    text(label, x, fy + 5, { width: half * 0.4 });
    text(value, x + half * 0.4, fy + 5, { width: half * 0.6, align: 'right' });
    if (label === 'IDV' && idv != null) money(doc, idv, x + half, fy + 5, 8.5, ink);
    doc.lineWidth(0.5).strokeColor(line).moveTo(x, fy + 18).lineTo(x + half, fy + 18).stroke();
  });
  y += 4 * 19 + 10;

  text(`${data.rows.length} quotation${data.rows.length === 1 ? '' : 's'}.${webUrl ? ' Tap a company to see the details.' : ''}`, x0, y, { width: w });
  if (webUrl) doc.link(x0, y - 2, w, 14, webUrl);
  y += 16;

  // ── One line per insurer, as on the web page ──
  const headH = 42;
  const payH = 25;
  const gap = 7;
  const disclaimerH = 20;
  const fullFooter = (frameW - 2) * FOOTER_RATIO;
  const smallFooter = 80;
  const titleH = 20;
  quoteSections(data.rows).forEach((section) => section.rows.forEach(({ r, i }, n) => {
    const title = n === 0 ? section.title : null;
    // A Pay button, as on the web page: this insurer's own link, or else the company's UPI address when set up.
    // With online payment set up, the customer pays Askus the discounted amount; the company's own link is only a fallback.
    const own = gateway ? null : r.paymentLink || null;
    const amount = payable(r) ?? 0;
    const canPay = !!own || ((upi || gateway) && !!webUrl && amount > 0);
    const cardH = canPay ? headH + payH + 7 : headH;
    // The footer gives up height before a line is pushed to a second page.
    if (y + (title ? titleH : 0) + cardH > frameBottom - smallFooter - disclaimerH) {
      closePage(smallFooter);
      doc.addPage({ size: 'A4', margin: 0 });
      y = openPage();
    }
    if (title) {
      text(title, x0, y + 4, { width: w, size: 10.5, color: teal });
      y += titleH;
    }
    doc.lineWidth(0.7).roundedRect(x0, y, w, cardH, 8).strokeColor(line).stroke();
    const mid = y + headH / 2;
    doc.circle(x0 + 18, mid, 8).fill(teal);
    doc.lineWidth(1.4).strokeColor('#fff').moveTo(x0 + 14, mid).lineTo(x0 + 22, mid).stroke().moveTo(x0 + 18, mid - 4).lineTo(x0 + 18, mid + 4).stroke();

    // Cover type and IDV sit under the name only when the insurers differ, as on the web page.
    const under = [cover ? null : r.policyType?.trim(), idv != null || r.idv == null ? null : `IDV ${digits(r.idv)}`].filter(Boolean).join('  •  ');
    const nameW = w - 34 - 258;
    const name = titleCase(r.insurer || '—');
    let size = 10.5;
    doc.font(BOLD).fontSize(size);
    while (size > 7 && doc.widthOfString(name) > nameW) doc.fontSize((size -= 0.5));
    text(name, x0 + 34, mid - (under ? 11 : 5), { width: nameW, size, color: navy });
    if (under) text(under, x0 + 34, mid + 4, { width: nameW, size: 7.5, color: muted });

    const figure = (label: string, value: number, right: number, color: string, big: number, sign = '') => {
      text(label, right - 100, y + 8, { width: 100, size: 7, align: 'right' });
      money(doc, value, right, y + 21, big, color, sign);
    };
    const right = x0 + w - 12;
    const pays = payable(r);
    if (pays != null) figure('You pay', pays, right, green, 12);
    else text('—', right - 40, mid - 5, { width: 40, align: 'right' });
    if (r.offer) figure('Discount', r.offer, right - 76, negative, 10, '–');
    if (r.policyAmount != null) figure('Total premium (incl. GST)', r.policyAmount, right - 150, navy, 10);
    // PDF viewers do not follow upi: links, so those are paid from the button on the web page.
    const payUrl = own && /^https:/i.test(own) ? own : webUrl ? `${webUrl}?open=${i}` : null;
    if (canPay) {
      const by = y + headH;
      doc.roundedRect(x0 + 10, by, w - 20, payH, 6).fill(green);
      const label = 'Pay ';
      const tail = own || gateway ? '' : ' by UPI';
      const size = 11;
      doc.font(BOLD).fontSize(size);
      if (amount > 0) {
        const amountW = moneyWidth(doc, amount, size);
        doc.font(BOLD).fontSize(size);
        const labelW = doc.widthOfString(label);
        const tailW = doc.widthOfString(tail);
        const from = x0 + (w - labelW - amountW - tailW) / 2;
        doc.fillColor('#fff').text(label, from, by + 7.5, { lineBreak: false });
        money(doc, amount, from + labelW + amountW, by + 7.5, size, '#ffffff');
        if (tail) doc.font(BOLD).fontSize(size).fillColor('#fff').text(tail, from + labelW + amountW, by + 7.5, { lineBreak: false });
      } else {
        text('Pay now', x0, by + 7.5, { width: w, size, color: '#fff', align: 'center' });
      }
      if (payUrl) doc.link(x0 + 10, by, w - 20, payH, payUrl);
    }
    // The line above the button opens this insurer on the web page.
    if (webUrl) doc.link(x0, y, w, headH, `${webUrl}?open=${i}`);
    y += cardH + gap;
  }));

  text('This is a quotation only, not a policy certificate. Final premium and terms are as per the insurer at the time of issue.',
    x0, y + 4, { width: w, size: 7, color: muted, align: 'center' });
  closePage(Math.max(smallFooter, Math.min(fullFooter, frameBottom - (y + disclaimerH))));
  doc.end();
  return done;
}
