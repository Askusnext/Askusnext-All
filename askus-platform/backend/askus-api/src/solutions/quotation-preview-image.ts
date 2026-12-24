import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'path';

/**
 * The picture WhatsApp shows when a customer is sent the quotation link: 1200x630 (the size link previews use), every
 * company with the amount to pay, readable without opening the page. Customer figures only.
 */
const FONTS = join(__dirname, '..', 'assets', 'fonts');
let ready = false;
const loadFonts = () => {
  if (ready) return;
  GlobalFonts.registerFromPath(join(FONTS, 'NotoSans_700Bold.ttf'), 'AskusBold');
  GlobalFonts.registerFromPath(join(FONTS, 'NotoSans_600SemiBold.ttf'), 'AskusSemi');
  ready = true;
};

export interface PreviewRow { insurer: string; policyType?: string | null; policyAmount?: number | null; offer?: number | null; payable?: number | null }
export interface PreviewData { customerName?: string | null; vehicleRegNo?: string | null; makeModel?: string | null; quoteDate?: string | null; rows: PreviewRow[] }

const W = 1200;
const H = 630;
const NAVY = '#12295f';
const GREEN = '#166534';
const MUTED = '#475569';
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const titleCase = (s: string) => s.replace(/(^|\s)([a-z])/g, (_, a, b) => a + b.toUpperCase());
const MAX_ROWS = 6;

export function renderQuotationPreview(d: PreviewData): Buffer {
  loadFonts();
  const c = createCanvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);

  // Header band
  const band = g.createLinearGradient(0, 0, W, 0);
  band.addColorStop(0, NAVY); band.addColorStop(1, '#0f766e');
  g.fillStyle = band;
  g.fillRect(0, 0, W, 118);
  g.fillStyle = '#ffffff';
  g.textBaseline = 'alphabetic';
  g.font = '700 25px AskusSemi';
  g.fillText('ASKUS NEXT GLOBAL SOLUTIONS', 40, 44);
  g.font = '700 44px AskusBold';
  g.fillText('Motor Insurance Quotation', 40, 94);
  // Number plate
  const reg = d.vehicleRegNo || '';
  if (reg) {
    g.font = '700 38px AskusBold';
    const tw = g.measureText(reg).width;
    const pw = tw + 56;
    const px = W - 40 - pw;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.roundRect(px, 24, pw, 70, 12); g.fill();
    g.strokeStyle = NAVY; g.lineWidth = 4; g.stroke();
    g.fillStyle = NAVY;
    g.fillText(reg, px + 28, 74);
  }

  // Who and what
  g.fillStyle = MUTED;
  g.font = '600 24px AskusSemi';
  const who = [d.customerName && titleCase(d.customerName.toLowerCase()), d.makeModel && titleCase(d.makeModel.toLowerCase())].filter(Boolean).join('   •   ');
  g.fillText(who.slice(0, 80), 40, 160);

  // Column heads
  const colTotal = 700; const colDisc = 880; const colPay = W - 40;
  g.font = '600 20px AskusSemi';
  g.fillStyle = MUTED;
  g.textAlign = 'right';
  g.fillText('Premium (incl. GST)', colTotal, 200);
  g.fillText('Discount', colDisc, 200);
  g.fillText('You pay', colPay, 200);
  g.textAlign = 'left';
  g.fillStyle = '#e2e8f0';
  g.fillRect(40, 210, W - 80, 2);

  // One line per company
  const rows = d.rows.slice(0, MAX_ROWS);
  const mixed = new Set(d.rows.map((r) => r.policyType)).size > 1;
  const more = d.rows.length - rows.length;
  const top = 214;
  const bottom = H - 86;
  const rh = Math.min(70, (bottom - top - (more > 0 ? 30 : 0)) / Math.max(rows.length, 1));
  rows.forEach((r, i) => {
    const y = top + i * rh;
    if (i % 2 === 1) { g.fillStyle = '#f8fafc'; g.fillRect(40, y, W - 80, rh); }
    const mid = y + rh / 2;
    g.textBaseline = 'middle';
    g.fillStyle = NAVY;
    g.font = '700 31px AskusBold';
    // The cover is named only when the quotes differ in it, as a company may be there twice.
    const cover = mixed ? r.policyType?.trim() : '';
    const full = titleCase(r.insurer.toLowerCase());
    if (cover) g.font = '700 27px AskusBold';
    let name = full;
    while (g.measureText(name).width > 470 && name.length > 4) name = name.slice(0, -2);
    g.fillText(name === full ? name : `${name}…`, 52, cover ? mid - rh * 0.17 : mid);
    if (cover) {
      g.fillStyle = MUTED; g.font = '600 19px AskusSemi';
      g.fillText(cover, 52, mid + rh * 0.24);
    }
    const total = r.policyAmount;
    g.textAlign = 'right';
    g.fillStyle = '#1e293b';
    g.font = '600 28px AskusSemi';
    g.fillText(total != null ? inr(total) : '—', colTotal, mid);
    g.fillStyle = r.offer ? '#b42318' : '#94a3b8';
    g.fillText(r.offer ? `– ${inr(r.offer)}` : '—', colDisc, mid);
    g.fillStyle = GREEN;
    g.font = '700 38px AskusBold';
    const pay = r.payable ?? total;
    g.fillText(pay != null ? inr(pay) : '—', colPay - 8, mid);
    g.textAlign = 'left';
  });
  g.textBaseline = 'alphabetic';
  if (more > 0) {
    g.fillStyle = MUTED; g.font = '600 22px AskusSemi';
    g.fillText(`+ ${more} more compan${more === 1 ? 'y' : 'ies'} on the page`, 52, top + rows.length * rh + 24);
  }

  // Call to action
  g.fillStyle = GREEN;
  g.beginPath(); g.roundRect(40, H - 74, W - 80, 52, 12); g.fill();
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.font = '700 28px AskusBold';
  g.fillText('Tap to see the full details and pay securely  →', W / 2, H - 38);
  g.textAlign = 'left';

  return c.toBuffer('image/png');
}
