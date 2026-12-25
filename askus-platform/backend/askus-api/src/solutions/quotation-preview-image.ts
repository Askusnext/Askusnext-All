import { createCanvas, loadImage } from '@napi-rs/canvas';
import { join } from 'path';
import { COLORS } from './letterhead-pdf';
import { quoteSections } from './quote-sections';
import { box, capitalize, companyName, figures, loadFonts, numberPlate, payButton, plateWidth, plusSign, TEXT, write, type SheetRow } from './quotation-sheet';

/**
 * The picture WhatsApp shows when a customer is sent the quotation link: 1200x630 (the shape link previews must have),
 * made of the same letterhead, number plate, company lines and Pay button as the quotation itself. Customer figures only.
 */
export type PreviewRow = SheetRow;
export interface PreviewData { customerName?: string | null; vehicleRegNo?: string | null; makeModel?: string | null; quoteDate?: string | null; rows: PreviewRow[] }

const W = 1200;
const H = 630;
const X = 36;
const MAX_ROWS = 6;

export async function renderQuotationPreview(d: PreviewData): Promise<Buffer> {
  loadFonts();
  const header = await loadImage(join(__dirname, '..', 'assets', 'branding', 'header.png'));
  const c = createCanvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);

  const headerH = 136;
  g.drawImage(header, 0, 0, (headerH * 853) / 188, headerH);
  const reg = d.vehicleRegNo || '';
  if (reg) {
    const k = 1.25;
    g.save();
    g.translate(W - X - plateWidth(reg) * k, 12);
    g.scale(k, k);
    numberPlate(g, reg, 0, 0);
    g.restore();
  }
  const who = [d.customerName, d.makeModel].filter(Boolean).join('  •  ');
  write(g, who, W - X, 114, { size: 21, align: 'right', color: TEXT, max: 500 });

  // In the page's order: Third Party first, then the package policies.
  const all = quoteSections(d.rows).flatMap((s) => s.rows.map(({ r }) => r));
  const rows = all.slice(0, MAX_ROWS);
  const more = all.length - rows.length;
  const mixed = new Set(all.map((r) => r.policyType)).size > 1;
  const space = H - 84 - (headerH + 10) - (more > 0 ? 28 : 0);
  const rh = Math.min(120, space / Math.max(rows.length, 1));
  // One or two companies stand in the middle rather than leaving the space below them empty.
  const top = headerH + 10 + (space - rh * rows.length) / 2;
  const k = Math.min(2, rh / 45);
  rows.forEach((r, i) => {
    const y = top + i * rh;
    const mid = y + (rh - 6) / 2;
    box(g, X, y, W - X * 2, rh - 6, 14, { fill: '#ffffff', stroke: COLORS.line, lineWidth: 2 });
    plusSign(g, X + 34, mid, 16);
    // The cover is named only when the quotes differ in it, as a company may be there twice.
    const cover = mixed ? r.policyType?.trim() : '';
    const room = figures(g, r, W - X - 20, mid, k) - (X + 64);
    companyName(g, capitalize(r.insurer), cover ?? '', X + 64, mid, room, Math.min(k, 1.8));
  });
  if (more > 0) write(g, `+ ${more} more quotation${more === 1 ? '' : 's'} on the page`, X + 6, top + rows.length * rh + 10, { size: 20 });

  payButton(g, 'Tap to see the full details and pay', X, H - 72, W - X * 2, 58, 27);
  return c.toBuffer('image/png');
}
