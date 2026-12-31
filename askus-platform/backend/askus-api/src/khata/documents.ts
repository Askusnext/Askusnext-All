import { Workbook, stream } from 'exceljs';
import { readFileSync } from 'fs';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import { create as qrCode, toBuffer as qrPng } from 'qrcode';
import { Db, Row } from './common/db';
import { fixMarks } from './common/fontkit-fix';
import { niceDay, rupees, todayIST } from './common/util';
import { BILL_LABEL } from './bills.service';
import { BillDesign } from './dto';
import { taxLine } from './tax';
import type { ColType, Report } from './reports.service';

const font = (pkg: string, file: string) => readFileSync(require.resolve(`@expo-google-fonts/${pkg}/${file}`));
const FONTS = {
  latin: [font('noto-sans', '400Regular/NotoSans_400Regular.ttf'), font('noto-sans', '700Bold/NotoSans_700Bold.ttf')],
  hindi: [font('noto-sans-devanagari', '400Regular/NotoSansDevanagari_400Regular.ttf'), font('noto-sans-devanagari', '700Bold/NotoSansDevanagari_700Bold.ttf')],
  tamil: [font('noto-sans-tamil', '400Regular/NotoSansTamil_400Regular.ttf'), font('noto-sans-tamil', '700Bold/NotoSansTamil_700Bold.ttf')],
} as Record<string, Buffer[]>;
fixMarks(FONTS.tamil[0]);
/** The other scripts are read from the disk the first time a shop uses one. */
const SCRIPTS: [RegExp, string, string][] = [
  [/[\u0980-\u09FF]/, 'bengali', 'Bengali'], [/[\u0A00-\u0A7F]/, 'gurmukhi', 'Gurmukhi'], [/[\u0A80-\u0AFF]/, 'gujarati', 'Gujarati'], [/[\u0B00-\u0B7F]/, 'oriya', 'Oriya'],
  [/[\u0C00-\u0C7F]/, 'telugu', 'Telugu'], [/[\u0C80-\u0CFF]/, 'kannada', 'Kannada'], [/[\u0D00-\u0D7F]/, 'malayalam', 'Malayalam'],
];
function fontFor(s: string) {
  // The sentence mark "।" is written with Hindi's letters in every northern script, so it alone does not make a text Hindi.
  if (/[\u0900-\u0963\u0966-\u097F]/.test(s)) return 'hindi';
  if (/[\u0B80-\u0BFF]/.test(s)) return 'tamil';
  const x = SCRIPTS.find(([has]) => has.test(s));
  if (!x) return 'latin';
  const [, pkg, name] = x;
  FONTS[pkg] ??= ['400Regular', '700Bold'].map((w) => font(`noto-sans-${pkg}`, `${w}/NotoSans${name}_${w}.ttf`));
  return pkg;
}
export const INK = '#1B2433', MUTED = '#5F6672';
const LINE = '#DDD8CC', TINT = '#F4F2ED', BLUE = '#0D5560';

export type Doc = PDFKit.PDFDocument;
type Opt = PDFKit.Mixins.TextOptions & { size?: number; bold?: boolean; color?: string };

/** Picks a font that has the letters: shop and customer names may be in any Indian script. */
function useFont(doc: Doc, s: string, o: Opt) {
  doc.font(FONTS[fontFor(s)][o.bold ? 1 : 0]).fontSize(o.size ?? 9).fillColor(o.color ?? INK);
}
export function text(doc: Doc, s: string, x: number, y: number, o: Opt = {}) {
  useFont(doc, s, o);
  doc.text(s, x, y, o);
}
export function height(doc: Doc, s: string, o: Opt) {
  useFont(doc, s, o);
  return doc.heightOfString(s, o);
}

export function pages(options: PDFKit.PDFDocumentOptions, build: (doc: Doc) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument(options);
    const parts: Buffer[] = [];
    doc.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    try { build(doc); doc.end(); } catch (e) { reject(e as Error); }
  });
}
function render(build: (doc: Doc) => void, landscape = false): Promise<Buffer> {
  return pages({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 36, bufferPages: true }, (doc) => {
    build(doc);
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // otherwise text this low starts a new page
      text(doc, `Page ${i + 1} of ${count}`, 36, doc.page.height - 26, { size: 7.5, color: MUTED, width: doc.page.width - 72, align: 'right' });
    }
  });
}

export const show = (v: unknown, type: ColType): string => {
  if (v === null || v === undefined || v === '') return '';
  if (type === 'money') return rupees(v as number);
  if (type === 'date') return niceDay(v as string);
  if (type === 'qty') return String((v as number) / 1000);
  if (type === 'percent') return `${(v as number) / 100}%`;
  return String(v);
};

/** Dark or white letters, whichever can be read on this colour. */
export function onColor(hex = TINT) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? INK : '#FFFFFF';
}

interface Cell { label: string; width: number; right?: boolean }
/** Draws a table that repeats its header on every page. Returns the y below it. */
function table(doc: Doc, cols: Cell[], rows: string[][], y: number, total?: string[], look: { head?: string; grid?: string } = {}) {
  const left = 36, width = doc.page.width - 72, pad = 5;
  const scale = width / cols.reduce((s, c) => s + c.width, 0);
  const w = cols.map((c) => c.width * scale);
  const edge = look.grid ?? LINE;
  const line = (cells: string[], bold: boolean, fill?: string) => {
    const h = Math.max(...cells.map((s, i) => height(doc, s || ' ', { size: 8.5, bold, width: w[i] - pad * 2 }))) + 8;
    if (y + h > doc.page.height - 40) { doc.addPage(); y = 36; if (!fill) head(); }
    if (fill) doc.rect(left, y, width, h).fill(fill);
    let x = left;
    cells.forEach((s, i) => { text(doc, s, x + pad, y + 4, { size: 8.5, bold, color: fill === look.head ? onColor(fill) : INK, width: w[i] - pad * 2, align: cols[i].right ? 'right' : 'left' }); x += w[i]; });
    if (look.grid) { x = left; for (const one of [...w, 0]) { doc.moveTo(x, y).lineTo(x, y + h); x += one; } doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(edge).stroke(); }
    y += h;
    doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.5).strokeColor(edge).stroke();
  };
  const head = () => line(cols.map((c) => c.label), true, look.head ?? TINT);
  head();
  rows.forEach((r) => line(r, false));
  if (total) line(total, true, TINT);
  return y;
}

export function reportPdf(r: Report) {
  const wide = r.columns.length > 6;
  return render((doc) => {
    const width = doc.page.width - 72;
    text(doc, r.shop, 36, 36, { size: 10, color: MUTED, width });
    text(doc, r.title, 36, doc.y + 2, { size: 17, bold: true, width });
    text(doc, r.subtitle, 36, doc.y + 1, { size: 9, color: MUTED, width });
    let y = doc.y + 12;
    if (r.summary.length) {
      r.summary.forEach((s, i) => {
        text(doc, s.label, 36 + i * 150, y, { size: 8.5, color: MUTED, width: 145 });
        text(doc, show(s.value, s.type), 36 + i * 150, y + 12, { size: 13, bold: true, width: 145 });
      });
      y += 42;
    }
    if (!r.rows.length) return text(doc, 'No records in this period.', 36, y, { color: MUTED });
    const cols = r.columns.map((c) => ({ label: c.label, right: c.type !== 'text' && c.type !== 'date', width: c.type === 'text' ? (['name', 'note', 'partyName', 'line'].includes(c.key) ? 130 : 72) : c.type === 'percent' ? 45 : 76 }));
    table(doc, cols, r.rows.map((row) => r.columns.map((c) => show(row[c.key], c.type))), y,
      r.totals && r.columns.map((c, i) => (i === 0 ? 'Total' : c.key in r.totals! ? show(r.totals![c.key], c.type) : '')));
  }, wide);
}

export async function reportXlsx(r: Report): Promise<Buffer> {
  const wb = new Workbook();
  const ws = wb.addWorksheet(r.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  ws.addRow([r.shop]); ws.addRow([r.title]).font = { bold: true, size: 14 }; ws.addRow([r.subtitle]); ws.addRow([]);
  const cell = (v: unknown, t: ColType) => v === null || v === undefined ? null : t === 'money' ? (v as number) / 100 : t === 'qty' ? (v as number) / 1000 : t === 'percent' ? (v as number) / 10000 : t === 'date' ? new Date(`${v}T00:00:00Z`) : String(v);
  const head = ws.addRow(r.columns.map((c) => c.label));
  head.font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: head.number }];
  for (const row of r.rows) ws.addRow(r.columns.map((c) => cell(row[c.key], c.type)));
  if (r.totals) ws.addRow(r.columns.map((c, i) => (i === 0 ? 'Total' : cell(r.totals![c.key], c.type)))).font = { bold: true };
  r.columns.forEach((c, i) => {
    const k = ws.getColumn(i + 1);
    k.width = c.type === 'text' ? 26 : 16;
    if (c.type === 'money') k.numFmt = '#,##0.00';
    if (c.type === 'percent') k.numFmt = '0.##%';
    if (c.type === 'date') k.numFmt = 'dd mmm yyyy';
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Labels with a barcode or a QR code of the same number, 24 to an A4 sheet (3 across, 8 down). */
export function labelsPdf(items: Row[], priceOf: (i: Row) => number, qr = false) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const JsBarcode = require('jsbarcode') as (to: object, text: string, o: object) => void;
  return pages({ size: 'A4', margin: 0 }, (doc) => {
    const w = doc.page.width / 3, h = doc.page.height / 8;
    items.forEach((i, n) => {
      if (n && n % 24 === 0) doc.addPage({ size: 'A4', margin: 0 });
      const x = (n % 3) * w, y = Math.floor((n % 24) / 3) * h;
      const paise = priceOf(i), price = paise > 0 ? `${rupees(paise)} / ${i.unit}` : '';
      if (qr) {
        const { size, data } = qrCode(i.barcode, { errorCorrectionLevel: 'M' }).modules, unit = 66 / size, tx = x + 90, tw = w - 100;
        for (let k = 0; k < data.length; k++) if (data[k]) doc.rect(x + 14 + (k % size) * unit, y + 16 + Math.floor(k / size) * unit, unit, unit);
        doc.fill('#000');
        useFont(doc, i.name, { size: 8.5, bold: true });
        doc.text(i.name, tx, y + 18, { width: tw, height: 34, ellipsis: true });
        text(doc, price, tx, y + 54, { size: 11, bold: true, width: tw, lineBreak: false });
        return text(doc, i.barcode, tx, y + 71, { size: 7, color: MUTED, width: tw, lineBreak: false });
      }
      const code = {} as { encodings: { data: string }[] };
      JsBarcode(code, i.barcode, { format: 'CODE128' });
      const bars = code.encodings.map((e) => e.data).join('');
      const unit = Math.min(1.1, (w - 32) / bars.length), left = x + (w - unit * bars.length) / 2;
      useFont(doc, i.name, { size: 8.5, bold: true });
      doc.text(i.name, x + 10, y + 12, { width: w - 20, height: 11, align: 'center', ellipsis: true, lineBreak: false });
      for (const m of bars.matchAll(/1+/g)) doc.rect(left + m.index! * unit, y + 26, m[0].length * unit, 34);
      doc.fill('#000');
      text(doc, i.barcode, x + 10, y + 63, { size: 7, color: MUTED, width: w - 20, align: 'center', lineBreak: false });
      text(doc, price, x + 10, y + 74, { size: 11, bold: true, width: w - 20, align: 'center', lineBreak: false });
    });
  });
}

export function slipPdf(s: Row) {
  return render((doc) => {
    const width = doc.page.width - 72, right = 36 + width;
    text(doc, s.shop.name, 36, 36, { size: 15, bold: true, width });
    if (s.shop.address) text(doc, s.shop.address, 36, doc.y + 1, { color: MUTED, width });
    text(doc, 'Salary slip', 36, doc.y + 14, { size: 13, bold: true, color: BLUE });
    text(doc, `${niceDay(s.from)} to ${niceDay(s.to)}`, 36, doc.y + 1, { color: MUTED });
    text(doc, s.name, 36, doc.y + 12, { size: 12, bold: true, width });
    text(doc, [`${rupees(s.salaryPaise)} a ${s.salaryType === 'MONTHLY' ? 'month' : 'day'}`, s.mobile].filter(Boolean).join(', '), 36, doc.y + 1, { color: MUTED, width });
    text(doc, `Present ${s.days.present}, half days ${s.days.half}, absent ${s.days.absent}, paid leave ${s.days.leave}`, 36, doc.y + 6, { width });
    let y = doc.y + 14;
    const rows: [string, number][] = [['Brought forward', s.broughtPaise], ['Salary earned', s.earnedPaise], ['Bonus', s.bonusPaise], ['Deductions', -s.deductionPaise], ['Paid this month', -s.paidPaise]];
    y = table(doc, [{ label: 'Particulars', width: 300 }, { label: 'Amount', width: 120, right: true }], rows.filter(([l, v]) => v || l === 'Salary earned').map(([l, v]) => [l, rupees(v)]), y, [s.duePaise < 0 ? 'Paid in advance' : 'Still to be paid', rupees(Math.abs(s.duePaise))]) + 18;
    if (s.payments.length) {
      const kind: Record<string, string> = { SALARY: 'Salary', ADVANCE: 'Advance', BONUS: 'Bonus', DEDUCTION: 'Deduction' };
      y = table(doc, [{ label: 'Date', width: 90 }, { label: 'Entry', width: 100 }, { label: 'Note', width: 160 }, { label: 'Amount', width: 90, right: true }], s.payments.map((p: Row) => [niceDay(p.payDate), kind[p.kind] + (p.mode ? `, ${p.mode === 'CASH' ? 'cash' : 'online'}` : ''), p.note ?? '', rupees(p.amountPaise)]), y);
    }
    text(doc, 'Signature', right - 140, y + 60, { color: MUTED, width: 140, align: 'center' });
  });
}

/** One workbook with every record of the shop. Rows are read and written in pages, so its size does not matter to memory. */
export async function fullExport(db: Db, bid: string): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'khata-'));
  try {
    const filename = join(dir, 'all.xlsx');
    const wb = new stream.xlsx.WorkbookWriter({ filename });
    const sheet = async (name: string, columns: [string, string, ColType?][], from: string, order = 'x.created_at, x.id') => {
      const ws = wb.addWorksheet(name);
      ws.columns = columns.map(([, header, t]) => ({ header, width: t ? 16 : 24, style: t === 'money' ? { numFmt: '#,##0.00' } : t === 'date' ? { numFmt: 'dd mmm yyyy' } : {} }));
      for (let offset = 0; ; offset += 5000) {
        const rows = await db.q(`SELECT ${columns.map(([sql], i) => `${sql} AS c${i}`).join(', ')} FROM ${from} ORDER BY ${order} LIMIT 5000 OFFSET ${offset}`, [bid]);
        for (const r of rows) ws.addRow(columns.map(([, , t], i) => { const v = r[`c${i}`]; return v === null ? null : t === 'money' ? Number(v) / 100 : t === 'qty' ? Number(v) / 1000 : v instanceof Date && t === 'date' ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())) : v; })).commit();
        if (rows.length < 5000) break;
      }
      ws.commit();
    };
    await sheet('Customers and suppliers', [['x.type', 'Type'], ['x.name', 'Name'], ['x.mobile', 'Mobile'], ['x.address', 'Address'], ['x.gstin', 'GSTIN'], ['x.balance_paise', 'Balance (they owe)', 'money'], ['x.due_date', 'Due date', 'date'], ['x.notes', 'Notes'], ["array_to_string(x.tags, ', ')", 'Tags'], ['x.archived_at IS NOT NULL', 'Archived']], 'khata.parties x WHERE x.business_id=$1');
    await sheet('Khata entries', [['x.entry_date', 'Date', 'date'], ['p.name', 'Name'], ["CASE x.kind WHEN 'GAVE' THEN x.amount_paise END", 'You gave', 'money'], ["CASE x.kind WHEN 'GOT' THEN x.amount_paise END", 'You got', 'money'], ['x.note', 'Details'], ['x.mode', 'Mode'], ['x.voided_at IS NOT NULL', 'Deleted']], 'khata.ledger_entries x JOIN khata.parties p ON p.id=x.party_id WHERE x.business_id=$1');
    await sheet('Items', [['x.name', 'Name'], ['x.kind', 'Kind'], ['x.unit', 'Unit'], ['x.barcode', 'Barcode'], ['x.hsn', 'HSN/SAC'], ['x.category', 'Category'], ['x.sale_price_paise', 'Sale price', 'money'], ['x.purchase_price_paise', 'Purchase price', 'money'], ['x.gst_bps/100.0', 'GST %'], ['x.stock_milli', 'In stock', 'qty'], ['x.archived_at IS NOT NULL', 'Archived']], 'khata.items x WHERE x.business_id=$1');
    await sheet('Stock changes', [['x.move_date', 'Date', 'date'], ['i.name', 'Item'], ['x.qty_milli', 'Quantity', 'qty'], ['x.reason', 'Reason'], ['b.number', 'Bill'], ['x.note', 'Note'], ['x.voided_at IS NOT NULL', 'Undone']], 'khata.stock_moves x JOIN khata.items i ON i.id=x.item_id LEFT JOIN khata.bills b ON b.id=x.bill_id WHERE x.business_id=$1');
    await sheet('Bills', [['x.bill_date', 'Date', 'date'], ['x.number', 'Number'], ['x.type', 'Type'], ['x.party_name', 'Name'], ['x.coupon_code', 'Coupon'], ['x.coupon_paise', 'Coupon discount', 'money'], ['x.taxable_paise', 'Taxable', 'money'], ['x.cgst_paise', 'CGST', 'money'], ['x.sgst_paise', 'SGST', 'money'], ['x.igst_paise', 'IGST', 'money'], ['x.total_paise', 'Total', 'money'], ['x.paid_paise', 'Paid', 'money'], ['x.cancelled_at IS NOT NULL', 'Cancelled']], 'khata.bills x WHERE x.business_id=$1');
    await sheet('Bill lines', [['b.number', 'Bill'], ['x.name', 'Item'], ['x.qty_milli', 'Quantity', 'qty'], ['x.unit', 'Unit'], ['x.price_paise', 'Price', 'money'], ['x.discount_paise', 'Discount', 'money'], ['x.gst_bps/100.0', 'GST %'], ['x.total_paise', 'Total', 'money']], 'khata.bill_lines x JOIN khata.bills b ON b.id=x.bill_id WHERE x.business_id=$1', 'b.created_at, x.position, x.id');
    await sheet('Cashbook', [['x.entry_date', 'Date', 'date'], ['x.category', 'Category'], ["CASE x.direction WHEN 'IN' THEN x.amount_paise END", 'In', 'money'], ["CASE x.direction WHEN 'OUT' THEN x.amount_paise END", 'Out', 'money'], ['x.mode', 'Mode'], ['x.note', 'Details'], ['x.voided_at IS NOT NULL', 'Deleted']], 'khata.cash_entries x WHERE x.business_id=$1');
    await sheet('Staff', [['x.name', 'Name'], ['x.mobile', 'Mobile'], ['x.salary_type', 'Paid by'], ['x.salary_paise', 'Salary', 'money'], ['x.joined_on', 'Joined', 'date'], ['x.archived_at IS NOT NULL', 'Left']], 'khata.employees x WHERE x.business_id=$1');
    await sheet('Attendance', [['x.day_date', 'Date', 'date'], ['e.name', 'Name'], ['x.status', 'Mark']], 'khata.attendance x JOIN khata.employees e ON e.id=x.employee_id WHERE x.business_id=$1', 'x.day_date, x.employee_id');
    await sheet('Staff payments', [['x.pay_date', 'Date', 'date'], ['e.name', 'Name'], ['x.kind', 'Kind'], ['x.amount_paise', 'Amount', 'money'], ['x.mode', 'Mode'], ['x.note', 'Note'], ['x.voided_at IS NOT NULL', 'Deleted']], 'khata.employee_payments x JOIN khata.employees e ON e.id=x.employee_id WHERE x.business_id=$1');
    await wb.commit();
    return await readFile(filename);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Everything a bill says, worked out once for all designs. `b.title` is set for papers that are not bills, such as a purchase order: those show no payment. */
async function billFacts(shop: Row, b: Row) {
  const due = b.totalPaise - b.paidPaise, taxed = b.cgstPaise + b.sgstPaise + b.igstPaise > 0;
  // The discounts are already inside the taxable amount. A coupon is named, so the customer can see it was used.
  const sums: [string, number, boolean?][] = [...(b.couponPaise ? [[`Coupon ${b.couponCode} taken off`, b.couponPaise] as [string, number]] : []), ['Taxable amount', b.taxablePaise]];
  if (b.igstPaise) sums.push(['IGST', b.igstPaise]);
  if (b.cgstPaise) sums.push(['CGST', b.cgstPaise], ['SGST', b.sgstPaise]);
  if (b.roundOffPaise) sums.push(['Round off', b.roundOffPaise]);
  sums.push(['Total', b.totalPaise, true]);
  if (b.type !== 'ESTIMATE' && !b.title) sums.push(['Paid', b.paidPaise], ['Balance', due, true]);
  return {
    taxed, sums,
    title: (b.title ?? (b.type === 'SALE' ? (shop.gstin ? 'Tax invoice' : 'Bill') : BILL_LABEL[b.type as keyof typeof BILL_LABEL])) as string,
    from: [shop.address, shop.phone, shop.gstin && `GSTIN ${shop.gstin}`].filter(Boolean) as string[],
    dates: [niceDay(b.billDate), b.dueDate && `Due ${niceDay(b.dueDate)}`].filter(Boolean) as string[],
    toLabel: b.type.startsWith('PURCHASE') || b.title ? 'Supplier' : 'Bill to',
    to: [b.partyAddress, b.partyMobile, b.partyGstin && `GSTIN ${b.partyGstin}`, b.referenceNo && `Reference ${b.referenceNo}`].filter(Boolean) as string[],
    end: [b.notes, shop.invoiceTerms].filter(Boolean) as string[],
    qr: shop.upiId && due > 0 && b.type === 'SALE' && !b.cancelledAt
      ? await qrPng(`upi://pay?pa=${encodeURIComponent(shop.upiId)}&pn=${encodeURIComponent(shop.name)}&am=${(due / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(b.number)}`, { margin: 0, width: 220 }) : null,
  };
}
type Facts = Awaited<ReturnType<typeof billFacts>>;

/** `roll` is the width of the printer's paper in millimetres. Without it the shop's own design is used. */
export async function billPdf(shop: Row, b: Row, logo?: Buffer, roll?: number) {
  const f = await billFacts(shop, b);
  // A purchase order is sent to a supplier, so it never comes out as a till slip.
  const design: BillDesign = shop.billDesign === 'ROLL' && b.title ? 'CLASSIC' : shop.billDesign ?? 'CLASSIC';
  return roll || design === 'ROLL' ? rollBill(shop, b, f, roll) : sheetBill(shop, b, f, design, logo);
}

/** An A4 bill. CLASSIC has a coloured line under the shop, BAND a coloured block across the top, BOXED ruled lines around everything. */
function sheetBill(shop: Row, b: Row, f: Facts, design: BillDesign, logo?: Buffer) {
  const color: string = shop.billColor ?? BLUE, band = design === 'BAND', boxed = design === 'BOXED';
  return render((doc) => {
    const width = doc.page.width - 72, right = 36 + width;
    const pad = boxed ? 8 : 0, ink = band ? onColor(color) : INK, soft = band ? ink : MUTED, accent = band ? ink : color;
    const x = 36 + pad, side = right - 180 - pad, wide = width * 0.6 - pad;
    const logoH = logo ? 50 : 0;
    if (band) {
      const h = [f.from.map((t) => height(doc, t, { width: wide }) + 1).reduce((a, n) => a + n, 0) + height(doc, shop.name, { size: 17, bold: true, width: wide }) + logoH, 20 + 14 * (f.dates.length + (b.cancelledAt ? 2 : 1))];
      doc.rect(0, 0, doc.page.width, Math.max(...h) + 50).fill(color);
      if (logo) doc.roundedRect(32, 24, 128, 46, 4).fill('#FFFFFF');
    }
    const y0 = band ? 26 : 36 + pad;
    if (logo) doc.image(logo, x, y0, { fit: [120, 42] });
    text(doc, shop.name, x, y0 + logoH, { size: 17, bold: true, color: ink, width: wide });
    for (const t of f.from) text(doc, t, x, doc.y + 1, { color: soft, width: wide });
    const leftEnd = doc.y, at = { width: 180, align: 'right' as const };
    text(doc, f.title, side, y0, { ...at, size: 14, bold: true, color: accent });
    text(doc, b.number, side, doc.y + 2, { ...at, bold: true, color: ink });
    for (const t of f.dates) text(doc, t, side, doc.y + 1, { ...at, color: soft });
    if (b.cancelledAt) text(doc, 'Cancelled', side, doc.y + 2, { ...at, bold: true, color: band ? ink : '#C0341D' });
    let y = Math.max(leftEnd, doc.y) + (band ? 34 : 12);
    if (design === 'CLASSIC') doc.moveTo(36, y).lineTo(right, y).lineWidth(1.5).strokeColor(color).stroke();
    const box = (from: number, to: number) => { if (boxed) doc.rect(36, from, width, to - from).lineWidth(0.5).strokeColor(color).stroke(); };
    box(36, y);
    const y1 = y;
    y += boxed ? 7 : band ? 0 : 10;
    text(doc, f.toLabel, x, y, { size: 8.5, color: MUTED });
    text(doc, b.partyName, x, doc.y + 1, { size: 11, bold: true, width: width - pad * 2 });
    for (const t of f.to) text(doc, t, x, doc.y + 1, { color: MUTED, width: width - pad * 2 });
    y = doc.y + (boxed ? 7 : 12);
    box(y1, y);

    const cols: Cell[] = [{ label: 'Item', width: 170 }, ...(f.taxed ? [{ label: 'HSN/SAC', width: 58 }] : []), { label: 'Qty', width: 62, right: true }, { label: 'Price', width: 72, right: true }, { label: 'Discount', width: 62, right: true }, ...(f.taxed ? [{ label: 'GST', width: 42, right: true }] : []), { label: 'Amount', width: 80, right: true }];
    y = table(doc, cols, b.lines.map((l: Row) => [l.batchNo ? `${l.name}\nBatch ${l.batchNo}${l.expiryDate ? ` exp ${niceDay(l.expiryDate).slice(3)}` : ''}` : l.name, ...(f.taxed ? [l.hsn ?? ''] : []), `${l.qtyMilli / 1000} ${l.unit}`, rupees(l.pricePaise), l.discountPaise ? rupees(l.discountPaise) : '', ...(f.taxed ? [`${l.gstBps / 100}%`] : []), rupees(l.totalPaise)]), y, undefined, band ? { head: color } : { grid: boxed ? color : undefined });
    y += 14;
    if (y > doc.page.height - 210) { doc.addPage(); y = 36; }

    const top = y;
    for (const [label, v, bold] of f.sums) {
      const bar = band && label === 'Total', c = bar ? ink : INK;
      if (bar) { y += 4; doc.rect(right - 268, y - 4, 268, 21).fill(color); }
      text(doc, label, right - 260, y, { size: bold ? 11 : 9, bold, color: c, width: 150 });
      text(doc, rupees(v), right - 110 - pad, y, { size: bold ? 11 : 9, bold, color: c, width: 105, align: 'right' });
      y += bar ? 23 : bold ? 20 : 15;
    }
    if (f.qr) { doc.image(f.qr, x, top, { width: 84 }); text(doc, `Scan to pay by UPI\n${shop.upiId}`, x + 94, top + 28, { color: MUTED, width: 150 }); }
    y = Math.max(y, top + (f.qr ? 94 : 0)) + (boxed ? 4 : 14);
    if (boxed) { box(top - 14, y); y += 10; }
    for (const t of f.end) { text(doc, t, 36, y, { size: 8.5, color: MUTED, width }); y = doc.y + 6; }
    if (shop.billSignature) {
      if (y > doc.page.height - 110) { doc.addPage(); y = 36; }
      text(doc, `For ${shop.name}`, right - 200, y + 6, { size: 9, bold: true, width: 200, align: 'right' });
      text(doc, 'Authorised signature', right - 200, Math.max(doc.y, y + 18) + 34, { size: 8.5, color: MUTED, width: 200, align: 'right' });
    }
  });
}

/** A slip for an 80 mm till printer: one page, just as long as the bill. */
function rollBill(shop: Row, b: Row, f: Facts, roll = 80) {
  // A 58 mm roll prints 48 mm of its width, and an 80 mm roll 72 mm.
  const paper = roll * 72 / 25.4, x = roll === 58 ? 14.2 : 11.4, width = paper - x * 2;
  const draw = (doc: Doc) => {
    const mid = { width, align: 'center' as const };
    let y = 10;
    const say = (t: string, o: Opt = {}) => { text(doc, t, x, y, { size: 8, width, ...o }); y = doc.y + 1; };
    const pair = (l: string, r: string, o: Opt = {}) => {
      const size = o.size ?? 8, h = height(doc, l, { size, ...o, width: width - 74 });
      text(doc, l, x, y, { ...o, size, width: width - 74 });
      text(doc, r, x + width - 72, y, { ...o, size, width: 72, align: 'right' });
      y += h + 1;
    };
    const rule = () => { y += 3; doc.moveTo(x, y).lineTo(x + width, y).dash(2, { space: 2 }).lineWidth(0.6).strokeColor(INK).stroke().undash(); y += 5; };
    say(shop.name, { ...mid, size: 13, bold: true });
    for (const t of f.from) say(t, mid);
    rule();
    pair(`${f.title} ${b.number}`, f.dates[0], { bold: true });
    if (b.cancelledAt) say('Cancelled', { bold: true });
    say(b.partyName);
    for (const t of [b.partyMobile, b.partyGstin && `GSTIN ${b.partyGstin}`, f.dates[1]].filter(Boolean)) say(t);
    rule();
    for (const l of b.lines as Row[]) {
      say(l.name, { bold: true });
      pair(`${l.qtyMilli / 1000} ${l.unit} at ${rupees(l.pricePaise)}${l.discountPaise ? `, ${rupees(l.discountPaise)} off` : ''}${f.taxed ? `, GST ${l.gstBps / 100}%` : ''}`, rupees(l.totalPaise));
      y += 2;
    }
    rule();
    for (const [label, v, bold] of f.sums) pair(label, rupees(v), bold ? { size: 10.5, bold: true } : {});
    if (f.qr) { y += 8; doc.image(f.qr, x + (width - 96) / 2, y, { width: 96 }); y += 100; say('Scan to pay by UPI', mid); say(shop.upiId, mid); }
    if (f.end.length) rule();
    for (const t of f.end) say(t, mid);
    if (shop.billSignature) { y += 34; say('Signature', { width, align: 'right' }); }
    return y;
  };
  // Drawn once on a long page only to learn how long the bill is.
  const long = 14_000, probe = new PDFDocument({ size: [paper, long], margin: 0 });
  const h = draw(probe);
  probe.end();
  return pages({ size: [paper, Math.min(h + 14, long)], margin: 0 }, draw);
}

/** A made-up bill, so the shop can see a design before choosing it. */
export function sampleBill(shop: Row): Row {
  const lines = [['Rice, 5 kg', 2000, 32000, 500, '1006'], ['Bath soap', 3000, 4500, 1800, '3401'], ['Tea powder, 250 g', 1000, 14000, 500, '0902']].map(([name, qtyMilli, pricePaise, gst, hsn]) => {
    const l = { name, unit: 'pcs', hsn, qtyMilli: qtyMilli as number, pricePaise: pricePaise as number, discountPaise: 0, taxInclusive: false, gstBps: shop.gstin ? (gst as number) : 0 };
    return { ...l, ...taxLine(l, false) };
  });
  const sum = (k: string) => lines.reduce((s, l) => s + (l as Row)[k], 0), exact = sum('totalPaise'), totalPaise = Math.round(exact / 100) * 100;
  const day = todayIST();
  return { type: 'SALE', number: 'Sample', billDate: day, partyName: 'Meena Stores', partyAddress: '12 Bazaar Street', partyMobile: '+91 98765 43210', lines, taxablePaise: sum('taxablePaise'), cgstPaise: sum('cgstPaise'), sgstPaise: sum('sgstPaise'), igstPaise: 0, roundOffPaise: totalPaise - exact, totalPaise, paidPaise: 20000 };
}
