import { createCanvas, GlobalFonts, loadImage, PDFDocument, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { join } from 'path';
import { COLORS } from './letterhead-pdf';
import { quoteSections } from './quote-sections';

/**
 * The customer's quotation, drawn once for both the PDF and the picture so they cannot drift apart. It follows the web
 * page behind the link (QuotationLetterpad and PremiumIntimationDoc.css in the web app) measure for measure: every size
 * here is that page's CSS pixel on its 760 px card. A change to the page's design belongs here too.
 * Customer figures only: no booked-via, OD discount, grid points, commission or margin.
 */
const FONTS = join(__dirname, '..', 'assets', 'fonts');
const BRAND = join(__dirname, '..', 'assets', 'branding');
let ready = false;
export const loadFonts = () => {
  if (ready) return;
  GlobalFonts.registerFromPath(join(FONTS, 'NotoSans_700Bold.ttf'), 'AskusBold');
  GlobalFonts.registerFromPath(join(FONTS, 'NotoSans_600SemiBold.ttf'), 'AskusSemi');
  ready = true;
};

export interface SheetRow { insurer: string; policyType?: string | null; idv?: number | null; policyAmount?: number | null; offer?: number | null; payable?: number | null; paymentLink?: string | null }
export interface SheetData {
  customerName?: string | null; vehicleRegNo?: string | null; makeModel?: string | null; fuelType?: string | null;
  expiryDate?: string | null; quoteDate?: string | null; ccGvw?: string | null; rows: SheetRow[];
}
export interface SheetOptions {
  /** The customer's page; in the PDF each company and Pay button opens it. */
  webUrl?: string | null;
  /** Askus's UPI address, when set up. */
  upi?: { id: string; name: string } | null;
  /** Online payment through Askus: the customer pays the discounted amount to us, not through the insurer's own link. */
  gateway?: boolean;
  /** Already paid: no more Pay buttons. */
  paid?: boolean;
}

export const INK = '#0b0f19';
export const TEXT = '#111827';
export const PAY_GREEN = '#166534';
const { navy, navyDeep, teal, line, negative } = COLORS;

export const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
/** As the page's `text-transform: capitalize`. */
export const capitalize = (s: string) => s.replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');

type G = SKRSContext2D;
interface TextStyle { size: number; color?: string; bold?: boolean; align?: 'left' | 'right' | 'center'; max?: number }

const setFont = (g: G, size: number, bold = false) => { g.font = `${size}px ${bold ? 'AskusBold' : 'AskusSemi'}`; };
export const widthOf = (g: G, s: string, size: number, bold = false) => { setFont(g, size, bold); return g.measureText(s).width; };

/** One line of text centred on `mid`; `x` is its left edge, right edge or centre, by `align`. Cut short with … past `max`. */
export function write(g: G, s: string, x: number, mid: number, o: TextStyle) {
  setFont(g, o.size, o.bold);
  let shown = s;
  if (o.max && g.measureText(s).width > o.max) {
    while (shown.length > 1 && g.measureText(`${shown}…`).width > o.max) shown = shown.slice(0, -1);
    shown = `${shown.trimEnd()}…`;
  }
  g.fillStyle = o.color ?? TEXT;
  g.textAlign = o.align ?? 'left';
  g.textBaseline = 'alphabetic';
  // Capitals and figures are about 0.71 em tall, so this puts their middle on `mid`.
  g.fillText(shown, x, mid + o.size * 0.357);
  g.textAlign = 'left';
}

/** A company's name with its cover and IDV under it, centred on `mid`. A long name goes on to a second line, as on the page. */
export function companyName(g: G, name: string, under: string, x: number, mid: number, max: number, k = 1) {
  const lines = [name];
  let size = 15 * k;
  if (widthOf(g, name, size, true) > max) {
    size = 13 * k;
    const words = name.split(' ');
    let first = words.shift() ?? '';
    while (words.length && widthOf(g, `${first} ${words[0]}`, size, true) <= max) first += ` ${words.shift()}`;
    lines.splice(0, 1, first, ...(words.length ? [words.join(' ')] : []));
  }
  const step = size * 1.25;
  const underStep = under ? 17 * k : 0;
  let y = mid - ((lines.length - 1) * step + underStep) / 2;
  for (const l of lines) { write(g, l, x, y, { size, bold: true, color: navy, max }); y += step; }
  if (under) write(g, under, x, y - step + underStep, { size: 11 * k, max });
}

export function box(g: G, x: number, y: number, w: number, h: number, r: number, o: { fill?: string | CanvasGradient; stroke?: string; lineWidth?: number }) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  if (o.fill) { g.fillStyle = o.fill as string; g.fill(); }
  if (o.stroke) { g.strokeStyle = o.stroke; g.lineWidth = o.lineWidth ?? 1; g.stroke(); }
}

const circle = (g: G, x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); };

const PLATE_H = 63;
const CELL = 18.6;
export const plateWidth = (reg: string) => 38 + 14 + 10 + 30 + 10 + Math.max(reg.length, 1) * CELL + 10 + 14;

/** The number plate, letters evenly spaced as on a real one. */
export function numberPlate(g: G, reg: string, x: number, y: number) {
  const w = plateWidth(reg);
  const mid = y + PLATE_H / 2;
  box(g, x + 1.5, y + 1.5, w - 3, PLATE_H - 3, 7, { fill: '#ffffff', stroke: INK, lineWidth: 3 });
  for (const rx of [x + 26, x + w - 26]) {
    g.strokeStyle = '#aab2c6'; g.lineWidth = 2;
    circle(g, rx, mid, 6); g.stroke();
    g.beginPath(); g.moveTo(rx - 3.5, mid); g.lineTo(rx + 3.5, mid); g.stroke();
  }
  const cx = x + 19 + 14 + 10 + 15;
  g.fillStyle = navy; circle(g, cx, mid, 15); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 2; circle(g, cx, mid - 5, 4); g.stroke();
  write(g, 'IND', cx, mid + 6, { size: 8, bold: true, color: '#ffffff', align: 'center' });
  [...reg].forEach((ch, i) => write(g, ch, cx + 25 + (i + 0.5) * CELL, mid, { size: 26, bold: true, color: INK, align: 'center' }));
}

/** The navy title pill, centred on `cx`. */
export function titlePill(g: G, cx: number, y: number) {
  const title = 'MOTOR INSURANCE QUOTATION';
  setFont(g, 13, true);
  g.letterSpacing = '0.5px';
  const w = g.measureText(title).width + 48;
  const fill = g.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  fill.addColorStop(0, navy); fill.addColorStop(1, navyDeep);
  box(g, cx - w / 2, y, w, 41, 20.5, { fill: fill as unknown as string });
  write(g, title, cx, y + 20.5, { size: 13, bold: true, color: '#ffffff', align: 'center' });
  g.letterSpacing = '0px';
}

/** The teal circle with a plus in front of each company. */
export function plusSign(g: G, cx: number, cy: number, r = 11) {
  g.fillStyle = teal; circle(g, cx, cy, r); g.fill();
  const a = r * 0.4;
  g.strokeStyle = '#ffffff'; g.lineWidth = r * 0.17;
  g.beginPath(); g.moveTo(cx - a, cy); g.lineTo(cx + a, cy); g.moveTo(cx, cy - a); g.lineTo(cx, cy + a); g.stroke();
}

/** The orange Pay button, with its padlock. */
export function payButton(g: G, label: string, x: number, y: number, w: number, h: number, size = 16) {
  const fill = g.createLinearGradient(x, y, x + w, y + h);
  fill.addColorStop(0, '#ff8a00'); fill.addColorStop(1, '#ff4d1a');
  box(g, x, y, w, h, 14, { fill: fill as unknown as string });
  const lock = size * 0.72;
  const gap = size * 0.45;
  const from = x + (w - (lock + gap + widthOf(g, label, size, true))) / 2;
  const mid = y + h / 2;
  g.strokeStyle = '#ffffff'; g.lineWidth = size * 0.12;
  g.beginPath(); g.arc(from + lock / 2, mid - size * 0.12, lock * 0.29, Math.PI, 0); g.stroke();
  box(g, from, mid - size * 0.12, lock, size * 0.56, 2, { fill: '#ffffff' });
  write(g, label, from + lock + gap, mid, { size, bold: true, color: '#ffffff' });
}

/** Total premium, discount and what the customer pays, right to left from `right`; returns where they start. */
export function figures(g: G, r: SheetRow, right: number, mid: number, k = 1): number {
  const pays = r.payable ?? r.policyAmount;
  const cols = [
    { label: 'You pay', value: pays != null ? inr(pays) : '—', color: PAY_GREEN, size: 16 * k },
    ...(r.offer ? [{ label: 'Discount', value: `– ${inr(r.offer)}`, color: negative, size: 14 * k }] : []),
    ...(r.policyAmount != null ? [{ label: 'Total premium (incl. GST)', value: inr(r.policyAmount), color: navy, size: 14 * k }] : []),
  ];
  let x = right;
  for (const c of cols) {
    write(g, c.label, x, mid - 11 * k, { size: 11 * k, align: 'right' });
    write(g, c.value, x, mid + 9 * k, { size: c.size, bold: true, color: c.color, align: 'right' });
    x -= Math.max(widthOf(g, c.label, 11 * k), widthOf(g, c.value, c.size, true)) + 22 * k;
  }
  return x;
}

// ───────────────────────── the sheet ─────────────────────────

const W = 760;
const X = 30;
const IN = W - X * 2;
const HEADER_H = (W * 188) / 853;
const FOOTER_H = (W * 230) / 853;
const HEAD_H = 65;
const PAY_H = 50;

interface Link { x: number; y: number; w: number; h: number; url: string }
/** A piece of the sheet that is never split over two pages. */
interface Block { h: number; draw: (g: G, y: number, link: (l: Link) => void) => void }

function blocksOf(g: G, d: SheetData, o: SheetOptions, header: Image, footer: Image): Block[] {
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
  const reg = d.vehicleRegNo || '—';
  const plateY = HEADER_H + 24;
  const pillY = plateY + PLATE_H + 18;
  const factsY = pillY + 41 + 20;
  const barY = factsY + 4 * 35 + 16;

  const top: Block = {
    h: barY + 31 + 8,
    draw: (c, y, link) => {
      c.drawImage(header, 0, y, W, HEADER_H);
      const pw = plateWidth(reg);
      const px = (W - pw) / 2;
      numberPlate(c, reg, px, y + plateY);
      const ruleY = y + plateY + PLATE_H / 2;
      for (const from of [px - 14 - 150, px + pw + 14]) {
        const fade = c.createLinearGradient(from, 0, from + 150, 0);
        fade.addColorStop(0, 'rgba(31,111,120,0)'); fade.addColorStop(0.15, teal); fade.addColorStop(0.85, teal); fade.addColorStop(1, 'rgba(31,111,120,0)');
        box(c, from, ruleY - 1.5, 150, 3, 1.5, { fill: fade as unknown as string });
      }
      titlePill(c, W / 2, y + pillY);
      const half = (IN - 18) / 2;
      facts.forEach(([label, value], i) => {
        const x = X + (i % 2) * (half + 18);
        const fy = y + factsY + Math.floor(i / 2) * 35;
        write(c, label, x, fy + 17, { size: 12.5 });
        const room = half - widthOf(c, label, 12.5) - 10;
        const size = Math.max(9.5, Math.min(12.5, (12.5 * room) / widthOf(c, value, 12.5, true)));
        write(c, value, x + half, fy + 17, { size, bold: true, color: INK, align: 'right', max: room });
        c.fillStyle = line; c.fillRect(x, fy + 34, half, 1);
      });
      const mid = y + barY + 15.5;
      write(c, `${d.rows.length} quotation${d.rows.length === 1 ? '' : 's'}. Tap a company to see the details.`, X, mid, { size: 12 });
      const openW = widthOf(c, 'Open all', 12, true) + 30;
      box(c, X + IN - openW, y + barY, openW, 31, 15.5, { stroke: line });
      write(c, 'Open all', X + IN - openW / 2, mid, { size: 12, bold: true, color: navy, align: 'center' });
      if (o.webUrl) link({ x: X, y: y + barY, w: IN, h: 31, url: o.webUrl });
    },
  };

  const cards = quoteSections(d.rows).flatMap((section) => section.rows.map(({ r, i }, n): Block => {
    const title = n === 0 ? section.title : null;
    const titleH = title ? 36 : 0;
    // As on the page: Askus's online payment first, then the company's own link, then our UPI address.
    const own = o.gateway ? null : r.paymentLink || null;
    const amount = r.payable ?? r.policyAmount ?? 0;
    const canPay = !o.paid && (!!own || ((o.gateway || !!o.upi) && amount > 0));
    const cardH = HEAD_H + (canPay ? PAY_H + 11 : 0);
    return {
      h: titleH + cardH + 8,
      draw: (c, y0, link) => {
        if (title) write(c, title, X, y0 + 17, { size: 14, bold: true, color: teal });
        const y = y0 + titleH;
        box(c, X + 0.5, y + 0.5, IN - 1, cardH - 1, 12, { fill: '#ffffff', stroke: line });
        const mid = y + HEAD_H / 2;
        plusSign(c, X + 26, mid);
        const under = [cover ? null : r.policyType?.trim(), idv != null || r.idv == null ? null : `IDV ${inr(r.idv)}`].filter(Boolean).join(' • ');
        const nameW = figures(c, r, X + IN - 15, mid) - (X + 49);
        companyName(c, capitalize(r.insurer || '—'), under, X + 49, mid, nameW);
        const here = o.webUrl ? `${o.webUrl}?open=${i}` : null;
        if (here) link({ x: X, y, w: IN, h: HEAD_H, url: here });
        if (canPay) {
          payButton(c, amount > 0 ? `Pay ${inr(amount)} Now` : 'Pay Now', X + 13, y + HEAD_H - 1, IN - 26, PAY_H);
          // PDF viewers do not follow upi: links, so those are paid from the button on the web page.
          const url = own && /^https:/i.test(own) ? own : here;
          if (url) link({ x: X + 13, y: y + HEAD_H - 1, w: IN - 26, h: PAY_H, url });
        }
      },
    };
  }));

  const upi = o.upi && !o.paid ? `On a computer, pay from your phone to UPI ID ${o.upi.id} (${o.upi.name}).` : null;
  const upiH = upi ? 32 : 0;
  const note = 'This is a quotation only, not a policy certificate. Final premium and terms are as per the insurer at the time of issue.';
  const end: Block = {
    h: upiH + 2 + 16 + 28 + FOOTER_H,
    draw: (c, y) => {
      if (upi) write(c, upi, W / 2, y + 13, { size: 12, align: 'center', max: IN });
      write(c, note, W / 2, y + upiH + 10, { size: 10.5, align: 'center', max: IN });
      c.drawImage(footer, 0, y + upiH + 46, W, FOOTER_H);
    },
  };
  return [top, ...cards, end];
}

const brand = () => Promise.all([loadImage(join(BRAND, 'header.png')), loadImage(join(BRAND, 'footer.png'))]);

/** One card (or one page's share of it): the rounded white sheet, its blocks from the top down, and the border over them. */
function drawCard(g: G, blocks: Block[], padTop: number, padBottom: number, link: (l: Link) => void): void {
  const h = heightOf(blocks) + padTop + padBottom;
  g.save();
  g.beginPath(); g.roundRect(0, 0, W, h, 22); g.clip();
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, h);
  let y = padTop;
  for (const b of blocks) { b.draw(g, y, link); y += b.h; }
  g.restore();
  box(g, 0.5, 0.5, W - 1, h - 1, 21.5, { stroke: line });
}
const heightOf = (blocks: Block[]) => blocks.reduce((s, b) => s + b.h, 0);

/** The sheet as a picture, as long as it needs to be, at twice the size of the page. */
export async function renderQuotationSheet(d: SheetData, o: SheetOptions = {}): Promise<Buffer> {
  loadFonts();
  const [header, footer] = await brand();
  const blocks = blocksOf(createCanvas(1, 1).getContext('2d'), d, o, header, footer);
  const margin = 12;
  const scale = 2;
  const c = createCanvas((W + margin * 2) * scale, Math.ceil(heightOf(blocks) + margin * 2) * scale);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.scale(scale, scale);
  g.translate(margin, margin);
  drawCard(g, blocks, 0, 0, () => undefined);
  return c.toBuffer('image/png');
}

const A4 = { w: 595, h: 842 };
const PAGE_MARGIN = 20;
const FULL = (A4.w - PAGE_MARGIN * 2) / W;
/** A sheet slightly too long for one page is made a little smaller; past this it would be hard to read and takes another page. */
const SMALLEST = FULL * 0.8;
const PAGE_PAD = 24;

/** Splits the sheet over pages of `room`; the closing block brings the last company along rather than standing alone. */
function paginate(blocks: Block[], room: number): Block[][] {
  const pages: Block[][] = [[]];
  let used = 0;
  for (const b of blocks) {
    if (used + b.h > room && pages[pages.length - 1].length) { pages.push([]); used = PAGE_PAD; }
    pages[pages.length - 1].push(b);
    used += b.h;
  }
  const last = pages[pages.length - 1];
  const before = pages[pages.length - 2];
  if (last.length === 1 && before?.length > 2) last.unshift(before.pop() as Block);
  return pages;
}

/** The same sheet as an A4 PDF, inside the paper's margins so nothing is cut off when printed. */
export async function renderQuotationSheetPdf(d: SheetData, o: SheetOptions = {}): Promise<Buffer> {
  loadFonts();
  const [header, footer] = await brand();
  const blocks = blocksOf(createCanvas(1, 1).getContext('2d'), d, o, header, footer);
  const room = A4.h - PAGE_MARGIN * 2;
  const fit = Math.min(FULL, room / heightOf(blocks));
  const scale = fit >= SMALLEST ? fit : FULL;
  const pages = fit >= SMALLEST ? [blocks] : paginate(blocks, room / scale - PAGE_PAD);
  const doc = new PDFDocument({ title: `Motor Insurance Quotation - ${d.vehicleRegNo || ''}`, author: 'Askus Next Global Solutions Private Limited' });
  pages.forEach((page, n) => {
    const g = doc.beginPage(A4.w, A4.h) as unknown as G;
    g.translate((A4.w - W * scale) / 2, PAGE_MARGIN);
    g.scale(scale, scale);
    drawCard(g, page, n ? PAGE_PAD : 0, n < pages.length - 1 ? PAGE_PAD - 8 : 0, (l) => g.annotateLinkUrl(l.x, l.y, l.x + l.w, l.y + l.h, l.url));
    doc.endPage();
  });
  return doc.close();
}
