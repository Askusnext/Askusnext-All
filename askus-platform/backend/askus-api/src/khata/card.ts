import { create as qrCode } from 'qrcode';
import { Row } from './common/db';
import type { CardDesign } from './dto';
import { Doc, INK, MUTED, height, onColor, pages, text } from './documents';

export interface Card { design: CardDesign; color: string; person: string | null; role: string | null; tagline: string | null; qr: 'NONE' | 'UPI' | 'CONTACT' }

/** 90 by 54 mm, the usual size in India. */
const MM = 72 / 25.4, W = 90 * MM, H = 54 * MM;

/** Mixes a colour into white. */
const tint = (hex: string, part: number) => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * part).toString(16).padStart(2, '0')).join('')}`;
const facts = (shop: Row) => [shop.phone && `+91 ${shop.phone.slice(3, 8)} ${shop.phone.slice(8)}`, shop.email, shop.address].filter(Boolean) as string[];
/** What the square code holds: a UPI payment, or a contact a phone can save. */
function code(shop: Row, k: Card) {
  if (k.qr === 'UPI') return shop.upiId ? `upi://pay?${new URLSearchParams({ pa: shop.upiId, pn: shop.name, cu: 'INR' }).toString().replace(/\+/g, '%20')}` : null;
  if (k.qr !== 'CONTACT') return null;
  const safe = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  return `MECARD:N:${safe(k.person ?? shop.name)};${k.person ? `ORG:${safe(shop.name)};` : ''}${shop.phone ? `TEL:${shop.phone};` : ''}${shop.email ? `EMAIL:${safe(shop.email)};` : ''}${shop.address ? `ADR:${safe(shop.address.replace(/\s+/g, ' '))};` : ''};`;
}
/** Drawn as squares, so it stays sharp at any size. */
function drawCode(doc: Doc, s: string, x: number, y: number, size: number) {
  const q = qrCode(s, { errorCorrectionLevel: 'M' }).modules, one = size / q.size;
  doc.roundedRect(x - 4, y - 4, size + 8, size + 8, 3).fill('#FFFFFF');
  for (let r = 0; r < q.size; r++) for (let c = 0; c < q.size; c++) if (q.get(r, c)) doc.rect(x + c * one, y + r * one, one + 0.05, one + 0.05);
  doc.fill(INK);
}

function drawCard(doc: Doc, shop: Row, k: Card, x0: number, y0: number, logo?: Buffer) {
  const color = k.color, on = onColor(color), qr = code(shop, k), list = facts(shop), mid = k.design === 'FRAME';
  doc.save();
  doc.rect(x0, y0, W, H).clip();
  doc.rect(x0, y0, W, H).fill(k.design === 'FULL' ? color : k.design === 'PAPER' ? tint(color, 0.1) : '#FFFFFF');
  // Where the words may stand, and in which colours, after the shape of the design is drawn.
  let x = x0 + 16, y = y0 + 15, w = W - 32, name = INK, soft = MUTED, accent = color, low = y0 + H - 14;
  if (k.design === 'PLAIN') { doc.rect(x0 + 16, y0 + 15, 3, H - 30).fill(color); x += 13; w -= 13; }
  if (k.design === 'BAND') { doc.rect(x0, y0, W * 0.3, H).fill(color); x = x0 + W * 0.3 + 14; w = W * 0.7 - 28; }
  if (k.design === 'FULL') { name = soft = accent = on; }
  if (k.design === 'TOP') doc.rect(x0, y0, W, H * 0.46).fill(color);
  if (k.design === 'CORNER') { doc.polygon([x0 + W * 0.62, y0], [x0 + W, y0], [x0 + W, y0 + H * 0.62]).fill(color); doc.polygon([x0 + W * 0.8, y0 + H], [x0 + W, y0 + H * 0.72], [x0 + W, y0 + H]).fill(tint(color, 0.35)); w = W * 0.62; }
  if (mid) { doc.rect(x0 + 7, y0 + 7, W - 14, H - 14).lineWidth(1).strokeColor(color).stroke(); doc.rect(x0 + 10, y0 + 10, W - 20, H - 20).lineWidth(0.4).strokeColor(color).stroke(); y += 5; low -= 4; }
  if (k.design === 'STRIPE') { doc.rect(x0, y0 + H - 13, W, 13).fill(color); low -= 11; }
  if (k.design === 'PAPER') doc.rect(x0 + 16, y0 + H - 60, 26, 2).fill(color);

  const align = mid ? 'center' as const : 'left' as const;
  const badge = (bx: number, by: number, size: number, back: string, front: string) => {
    if (logo) { doc.roundedRect(bx - 3, by - 3, size + 6, size + 6, 4).fill('#FFFFFF'); doc.image(logo, bx, by, { fit: [size, size], align: 'center', valign: 'center' }); return; }
    doc.circle(bx + size / 2, by + size / 2, size / 2).fill(back);
    const o = { size: size * 0.5, bold: true, color: front, width: size, align: 'center' as const, lineBreak: false }, first = [...shop.name][0].toUpperCase();
    text(doc, first, bx, by + (size - height(doc, first, o)) / 2, o);
  };
  if (k.design === 'BAND') { badge(x0 + W * 0.15 - 19, y0 + (qr ? 16 : H / 2 - 19), 38, on, color); if (qr) drawCode(doc, qr, x0 + W * 0.15 - 25, y0 + H - 66, 50); }
  // The code sits at the bottom right in the other designs, and the lines beside it stay clear of it.
  const codeSize = 50, beside = qr && k.design !== 'BAND' ? codeSize + 14 : 0;

  // One line each, made smaller until it fits: a long shop name must never run off the card.
  const line = (s: string, size: number, o: { bold?: boolean; color: string; min?: number; width?: number; lines?: number }) => {
    const width = o.width ?? w;
    let z = size;
    while (z > (o.min ?? size * 0.62) && height(doc, s, { size: z, bold: o.bold, width }) > z * 1.75 * (o.lines ?? 1)) z -= 0.5;
    const h = Math.min(height(doc, s, { size: z, bold: o.bold, width }), z * 1.75 * (o.lines ?? 1));
    text(doc, s, x, y, { size: z, bold: o.bold, color: o.color, width, align, height: h, ellipsis: true, lineGap: -1 });
    y += h;
  };
  const top = k.design === 'TOP';
  if (logo && !mid && k.design !== 'BAND') { badge(x0 + W - 46, y0 + 13, 30, '#FFFFFF', color); if (k.design !== 'CORNER') w -= 40; }
  line(shop.name, 16, { bold: true, color: top ? on : k.design === 'PLAIN' || k.design === 'PAPER' || mid ? accent : name });
  const about = k.tagline ?? shop.category;
  if (about) line(about, 7.5, { color: top ? on : soft });
  w = k.design === 'BAND' ? W * 0.7 - 28 : k.design === 'CORNER' ? W * 0.62 : k.design === 'PLAIN' ? W - 45 : W - 32;

  // The rest is measured first and then stands on the bottom edge.
  const under = [k.person && { s: k.person, size: 9.5, bold: true, color: name }, k.role && { s: k.role, size: 7, bold: false, color: soft }, ...list.map((s) => ({ s, size: 7.5, bold: false, color: name === INK ? INK : name }))].filter(Boolean) as { s: string; size: number; bold: boolean; color: string }[];
  const width = w - beside, tall = (f: (typeof under)[number]) => Math.min(height(doc, f.s, { size: f.size, bold: f.bold, width }), f.size * 3.1);
  const all = under.reduce((n, f) => n + tall(f), 0) + (k.person && list.length ? 3 : 0);
  y = Math.max(y + 3, low - all);
  if (k.design === 'PAPER') { doc.rect(x0 + 16, y0 + H - 62, 26, 4).fill(tint(color, 0.1)); doc.rect(x0 + 16, y - 7, 26, 1.6).fill(color); }
  for (const [i, f] of under.entries()) {
    const h = tall(f);
    if (y + h > low + 4) break;
    text(doc, f.s, x, y, { size: f.size, bold: f.bold, color: f.color, width, align: mid && beside ? 'left' : align, height: h, ellipsis: true, lineGap: -1 });
    y += h + (k.person && i === (k.role ? 1 : 0) ? 3 : 0);
  }
  if (qr && k.design !== 'BAND') drawCode(doc, qr, x0 + W - 18 - codeSize, y0 + H - (k.design === 'STRIPE' ? 27 : 18) - codeSize, codeSize);
  doc.restore();
}

/** One card on a page of its own size, or ten on an A4 sheet with marks for cutting. */
export function cardPdf(shop: Row, k: Card, sheet: boolean, logo?: Buffer) {
  if (!sheet) return pages({ size: [W, H], margin: 0 }, (doc) => drawCard(doc, shop, k, 0, 0, logo));
  return pages({ size: 'A4', margin: 0 }, (doc) => {
    const left = (doc.page.width - W * 2) / 2, top = (doc.page.height - H * 5) / 2;
    for (let i = 0; i < 10; i++) drawCard(doc, shop, k, left + (i % 2) * W, top + Math.floor(i / 2) * H, logo);
    doc.lineWidth(0.4).strokeColor(MUTED);
    for (let c = 0; c <= 2; c++) for (const [a, b] of [[top - 14, top - 4], [top + H * 5 + 4, top + H * 5 + 14]]) doc.moveTo(left + c * W, a).lineTo(left + c * W, b).stroke();
    for (let r = 0; r <= 5; r++) for (const [a, b] of [[left - 14, left - 4], [left + W * 2 + 4, left + W * 2 + 14]]) doc.moveTo(a, top + r * H).lineTo(b, top + r * H).stroke();
  });
}
