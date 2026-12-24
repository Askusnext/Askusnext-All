import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { join } from 'path';
import { COLORS } from './letterhead-pdf';
import { quoteSections } from './quote-sections';

/**
 * The customer's quotation as a picture of the same A4 sheet as the PDF and the web page: letterhead, number plate, facts,
 * one line per company, footer. Drawn in the PDF's own measurements (points) at twice the size, so it matches it exactly.
 * Customer figures only.
 */
const FONTS = join(__dirname, '..', 'assets', 'fonts');
const BRAND = join(__dirname, '..', 'assets', 'branding');
let ready = false;
const loadFonts = () => {
  if (ready) return;
  GlobalFonts.registerFromPath(join(FONTS, 'NotoSans_700Bold.ttf'), 'AskusBold');
  ready = true;
};

export interface SheetRow { insurer: string; policyType?: string | null; idv?: number | null; policyAmount?: number | null; offer?: number | null; payable?: number | null }
export interface SheetData {
  customerName?: string | null; vehicleRegNo?: string | null; makeModel?: string | null; fuelType?: string | null;
  expiryDate?: string | null; quoteDate?: string | null; ccGvw?: string | null; rows: SheetRow[];
}

const SCALE = 2;
const PAGE_W = 595;
const PAGE_H = 842;
const FRAME = 24;
const HEADER_RATIO = 188 / 853;
const FOOTER_RATIO = 230 / 853;
const green = '#166534';
const digits = (n: number) => Math.round(n).toLocaleString('en-IN');
const inr = (n: number) => `₹${digits(n)}`;
const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());

export async function renderQuotationSheet(d: SheetData): Promise<Buffer> {
  loadFonts();
  const { navy, teal, ink, muted, line, negative } = COLORS;
  const frameW = PAGE_W - FRAME * 2;
  const x0 = FRAME + 20;
  const w = frameW - 40;
  const headH = 42;
  const gap = 7;
  const smallFooter = 80;
  const fullFooter = (frameW - 2) * FOOTER_RATIO;

  // A long list grows the sheet instead of running onto a second page.
  const topOfRows = FRAME + frameW * HEADER_RATIO + 10 + 46 + 34 + 4 * 19 + 10 + 16;
  const sections = quoteSections(d.rows);
  const titleH = 20;
  const rowsEnd = topOfRows + d.rows.length * (headH + gap) + sections.filter((s) => s.title).length * titleH;
  const pageH = Math.max(PAGE_H, Math.ceil(rowsEnd + 20 + smallFooter + FRAME));
  const frameBottom = pageH - FRAME;

  const c = createCanvas(PAGE_W * SCALE, pageH * SCALE);
  const g = c.getContext('2d');
  g.scale(SCALE, SCALE);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, PAGE_W, pageH);
  g.textBaseline = 'top';

  const text = (s: string, x: number, y: number, o: { size?: number; color?: string; align?: 'left' | 'right' | 'center'; width?: number; spacing?: number }) => {
    g.font = `700 ${o.size ?? 8.5}px AskusBold`;
    g.fillStyle = o.color ?? ink;
    g.textAlign = o.align ?? 'left';
    (g as unknown as { letterSpacing: string }).letterSpacing = o.spacing ? `${o.spacing}px` : '0px';
    const ax = o.align === 'right' ? x + (o.width ?? 0) : o.align === 'center' ? x + (o.width ?? 0) / 2 : x;
    g.fillText(s, ax, y + 1, o.width && o.align !== 'right' && o.align !== 'center' ? o.width : undefined);
    (g as unknown as { letterSpacing: string }).letterSpacing = '0px';
  };
  const rrect = (x: number, y: number, ww: number, hh: number, r: number) => { g.beginPath(); g.roundRect(x, y, ww, hh, r); };

  // Letterhead
  const header = await loadImage(join(BRAND, 'header.png'));
  const headH2 = frameW * HEADER_RATIO;
  g.drawImage(header, FRAME + 1, FRAME + 1, frameW - 2, headH2);
  let y = FRAME + headH2 + 10;

  // Number plate
  const plateW = 210;
  const plateX = (PAGE_W - plateW) / 2;
  g.lineWidth = 2; g.strokeStyle = navy; rrect(plateX, y, plateW, 36, 6); g.stroke();
  g.fillStyle = navy; g.beginPath(); g.arc(plateX + 24, y + 18, 9, 0, Math.PI * 2); g.fill();
  text('IND', plateX + 14, y + 15, { width: 20, size: 6, color: '#fff', align: 'center' });
  text(d.vehicleRegNo || '—', plateX + 38, y + 9, { width: plateW - 46, size: 17, align: 'center', spacing: 2 });
  g.lineWidth = 1.4; g.strokeStyle = teal;
  g.beginPath(); g.moveTo(x0 + 20, y + 18); g.lineTo(plateX - 14, y + 18); g.moveTo(plateX + plateW + 14, y + 18); g.lineTo(x0 + w - 20, y + 18); g.stroke();
  y += 46;

  // Title pill
  const title = 'MOTOR INSURANCE QUOTATION';
  g.font = '700 9.5px AskusBold';
  const pillW = g.measureText(title).width + 40;
  g.fillStyle = navy; rrect((PAGE_W - pillW) / 2, y, pillW, 22, 11); g.fill();
  text(title, (PAGE_W - pillW) / 2, y + 6, { width: pillW, size: 9.5, color: '#fff', align: 'center' });
  y += 34;

  // Facts, two to a line
  const same = <T,>(v: (r: SheetRow) => T) => {
    const vals = d.rows.map(v);
    return vals.every((x) => x === vals[0]) ? vals[0] : undefined;
  };
  const cover = same((r) => r.policyType?.trim() || undefined);
  const idv = same((r) => r.idv);
  const facts: [string, string][] = [
    ['Insured Name', d.customerName || '—'], ['Make / Model', d.makeModel || '—'],
    ['Policy Type', cover ?? 'See each company'], ['IDV', idv != null ? inr(idv) : 'See each company'],
    ['Fuel Type', d.fuelType || '—'], ['SC / CC / GVW', d.ccGvw || '—'],
    ['Previous Expiry', fmtDate(d.expiryDate)], ['Quote Date', d.quoteDate || fmtDate(new Date().toISOString())],
  ];
  const half = (w - 16) / 2;
  facts.forEach(([label, value], i) => {
    const x = x0 + (i % 2) * (half + 16);
    const fy = y + Math.floor(i / 2) * 19;
    text(label, x, fy + 5, { width: half * 0.4 });
    let v = value;
    g.font = '700 8.5px AskusBold';
    while (g.measureText(v).width > half * 0.6 && v.length > 4) v = v.slice(0, -2);
    text(v === value ? v : `${v}…`, x + half * 0.4, fy + 5, { width: half * 0.6, align: 'right' });
    g.lineWidth = 0.5; g.strokeStyle = line; g.beginPath(); g.moveTo(x, fy + 18); g.lineTo(x + half, fy + 18); g.stroke();
  });
  y += 4 * 19 + 10;

  text(`${d.rows.length} quotation${d.rows.length === 1 ? '' : 's'}.`, x0, y, { width: w });
  y += 16;

  // One line per company
  sections.forEach((section) => section.rows.forEach(({ r }, n) => {
    if (n === 0 && section.title) {
      text(section.title, x0, y + 3, { width: w, size: 10.5, color: teal });
      y += titleH;
    }
    g.lineWidth = 0.7; g.strokeStyle = line; rrect(x0, y, w, headH, 8); g.stroke();
    const mid = y + headH / 2;
    g.fillStyle = teal; g.beginPath(); g.arc(x0 + 18, mid, 8, 0, Math.PI * 2); g.fill();
    g.lineWidth = 1.4; g.strokeStyle = '#fff';
    g.beginPath(); g.moveTo(x0 + 14, mid); g.lineTo(x0 + 22, mid); g.moveTo(x0 + 18, mid - 4); g.lineTo(x0 + 18, mid + 4); g.stroke();

    const under = [cover ? null : r.policyType?.trim(), idv != null || r.idv == null ? null : `IDV ${digits(r.idv)}`].filter(Boolean).join('  •  ');
    const nameW = w - 34 - 258;
    const name = titleCase(r.insurer || '—');
    let size = 10.5;
    g.font = `700 ${size}px AskusBold`;
    while (size > 7 && g.measureText(name).width > nameW) { size -= 0.5; g.font = `700 ${size}px AskusBold`; }
    text(name, x0 + 34, mid - (under ? 11 : 5), { size, color: navy });
    if (under) text(under, x0 + 34, mid + 4, { size: 7.5, color: muted });

    const figure = (label: string, value: number, right: number, color: string, big: number, sign = '') => {
      text(label, right - 100, y + 8, { width: 100, size: 7, align: 'right' });
      text(`${sign ? `${sign} ` : ''}${inr(value)}`, right - 100, y + 21, { width: 100, size: big, color, align: 'right' });
    };
    const right = x0 + w - 12;
    const pays = r.payable ?? r.policyAmount;
    if (pays != null) figure('You pay', pays, right, green, 12);
    else text('—', right - 40, mid - 5, { width: 40, align: 'right' });
    if (r.offer) figure('Discount', r.offer, right - 76, negative, 10, '–');
    if (r.policyAmount != null) figure('Total premium (incl. GST)', r.policyAmount, right - 150, navy, 10);
    y += headH + gap;
  }));

  text('This is a quotation only, not a policy certificate. Final premium and terms are as per the insurer at the time of issue.',
    x0, y + 4, { width: w, size: 7, color: muted, align: 'center' });

  // Footer, then the frame over everything
  const footer = await loadImage(join(BRAND, 'footer.png'));
  const footerH = Math.max(smallFooter, Math.min(fullFooter, frameBottom - (y + 20)));
  const fw = Math.min(frameW - 2, footerH / FOOTER_RATIO);
  g.drawImage(footer, FRAME + (frameW - fw) / 2, frameBottom - 1 - fw * FOOTER_RATIO, fw, fw * FOOTER_RATIO);
  g.lineWidth = 0.8; g.strokeStyle = line; rrect(FRAME, FRAME, frameW, frameBottom - FRAME, 12); g.stroke();

  return c.toBuffer('image/png');
}
