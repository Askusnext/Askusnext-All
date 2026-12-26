import { loadImage, PDFDocument, type SKRSContext2D } from '@napi-rs/canvas';
import { join } from 'path';
import { COLORS } from './letterhead-pdf';
import { box, inr, loadFonts, PAY_GREEN, TEXT, write } from './quotation-sheet';

/**
 * What an Askus Partner can earn for a referral, by vehicle. This is handed out to partners and anyone they share it
 * with, so it says only "up to": never the commission behind it or how the bonus is worked out.
 */
export const PARTNER_EARNINGS = {
  title: 'Askus Partner Earning Slab',
  intro: 'Refer a customer for motor insurance and earn a referral bonus when the policy is issued.',
  vehicles: [
    { name: 'Two-wheeler', detail: 'Bikes and scooters', upTo: 300 },
    { name: 'Car (own board)', detail: 'Private cars', upTo: 500 },
    { name: 'Taxi', detail: 'Cars registered as taxis', upTo: 2000 },
  ],
  /** Policies in a month, for the examples. */
  examples: [5, 10, 25],
  steps: ['Refer a customer whose vehicle needs insurance.', 'Askus arranges the quotation and the policy.', 'The policy is issued and the customer has paid.', 'Your referral bonus is paid to you.'],
  notes: [
    'The amounts are the highest bonus for one policy. The bonus for a policy depends on the vehicle, the insurance company and the cover, and some policies may not carry a bonus.',
    'You can see the bonus for each of your referrals, and whether it is paid, under Referral Commission in your Askus Partner account.',
    'Askus may change these amounts. Please check your account for the latest slab.',
  ],
};

const W = 760;
const X = 40;
const IN = W - X * 2;
const HEADER_H = (W * 188) / 853;
const FOOTER_H = (W * 230) / 853;
/** A4 in proportion. */
const H = Math.round((W * 297) / 210);
const { navy, navyDeep, teal, line } = COLORS;
const BRAND = join(__dirname, '..', 'assets', 'branding');

/** Writes `s` over as many lines as it needs and returns the y under it. */
function paragraph(g: SKRSContext2D, s: string, x: number, y: number, max: number, size: number): number {
  g.font = `${size}px AskusSemi`;
  let row = '';
  const rows: string[] = [];
  for (const word of s.split(' ')) {
    if (row && g.measureText(`${row} ${word}`).width > max) { rows.push(row); row = word; } else row = row ? `${row} ${word}` : word;
  }
  rows.push(row);
  rows.forEach((r, i) => write(g, r, x, y + size * 0.75 + i * size * 1.5, { size, color: TEXT }));
  return y + rows.length * size * 1.5;
}

/** The slab as one A4 page on the Askus letterhead. */
export async function partnerEarningsPdf(): Promise<Buffer> {
  loadFonts();
  const [header, footer] = await Promise.all([loadImage(join(BRAND, 'header.png')), loadImage(join(BRAND, 'footer.png'))]);
  const e = PARTNER_EARNINGS;
  const doc = new PDFDocument({ title: e.title, author: 'Askus Next Global Solutions Private Limited' });
  const g = doc.beginPage(595, 842) as unknown as SKRSContext2D;
  g.scale(595 / W, 595 / W);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.drawImage(header, 0, 0, W, HEADER_H);
  g.drawImage(footer, 0, H - FOOTER_H, W, FOOTER_H);

  let y = HEADER_H + 22;
  write(g, e.title, W / 2, y + 14, { size: 26, bold: true, color: navy, align: 'center' });
  y += 38;
  write(g, e.intro, W / 2, y + 8, { size: 13, align: 'center', max: IN });
  y += 32;

  const gap = 14;
  const cw = (IN - gap * (e.vehicles.length - 1)) / e.vehicles.length;
  e.vehicles.forEach((v, i) => {
    const x = X + i * (cw + gap);
    const fill = g.createLinearGradient(x, y, x + cw, y + 142);
    fill.addColorStop(0, navy); fill.addColorStop(1, navyDeep);
    box(g, x, y, cw, 142, 14, { fill: fill as unknown as string });
    const mid = x + cw / 2;
    write(g, v.name, mid, y + 25, { size: 16, bold: true, color: '#ffffff', align: 'center', max: cw - 20 });
    write(g, v.detail, mid, y + 46, { size: 11.5, color: '#ffffff', align: 'center', max: cw - 20 });
    write(g, 'Up to', mid, y + 73, { size: 12, color: '#ffffff', align: 'center' });
    write(g, inr(v.upTo), mid, y + 98, { size: 32, bold: true, color: '#ffd166', align: 'center' });
    write(g, 'bonus per policy', mid, y + 124, { size: 12, color: '#ffffff', align: 'center' });
  });
  y += 142 + 24;

  write(g, 'What you could earn in a month', X, y + 9, { size: 15, bold: true, color: navy });
  y += 26;
  const rowH = 29;
  const first = 180;
  const col = (IN - first) / e.vehicles.length;
  box(g, X, y, IN, rowH, 0, { fill: teal });
  write(g, 'Policies in the month', X + 12, y + rowH / 2, { size: 12, bold: true, color: '#ffffff' });
  e.vehicles.forEach((v, i) => write(g, v.name, X + first + (i + 1) * col - 14, y + rowH / 2, { size: 12, bold: true, color: '#ffffff', align: 'right', max: col - 20 }));
  e.examples.forEach((n, r) => {
    const top = y + rowH * (r + 1);
    if (r % 2) { g.fillStyle = '#f3f7f8'; g.fillRect(X, top, IN, rowH); }
    g.fillStyle = line; g.fillRect(X, top + rowH - 1, IN, 1);
    write(g, `${n} policies`, X + 12, top + rowH / 2, { size: 13 });
    e.vehicles.forEach((v, i) => write(g, `Up to ${inr(n * v.upTo)}`, X + first + (i + 1) * col - 14, top + rowH / 2, { size: 13, bold: true, color: PAY_GREEN, align: 'right' }));
  });
  y += rowH * (e.examples.length + 1) + 22;

  write(g, 'How it works', X, y + 9, { size: 15, bold: true, color: navy });
  y += 27;
  e.steps.forEach((s, i) => {
    g.fillStyle = teal; g.beginPath(); g.arc(X + 10, y + 10, 10, 0, Math.PI * 2); g.fill();
    write(g, String(i + 1), X + 10, y + 10, { size: 12, bold: true, color: '#ffffff', align: 'center' });
    write(g, s, X + 30, y + 10, { size: 13, max: IN - 30 });
    y += 26;
  });
  y += 12;

  write(g, 'Please note', X, y + 9, { size: 15, bold: true, color: navy });
  y += 24;
  for (const n of e.notes) {
    g.fillStyle = teal; g.beginPath(); g.arc(X + 4, y + 9, 2.5, 0, Math.PI * 2); g.fill();
    y = paragraph(g, n, X + 16, y, IN - 16, 11.5) + 5;
  }
  if (y > H - FOOTER_H) throw new Error('The earning slab no longer fits on one page.');
  doc.endPage();
  return doc.close();
}
