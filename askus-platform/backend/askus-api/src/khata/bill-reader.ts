/**
 * Turns the text read from a photo of a supplier's bill into the fields of a purchase bill.
 * The reading itself (OCR) happens on the shopkeeper's own phone or computer, which costs nothing. This part gets each piece of
 * text with its place on the page, finds the table, and checks the arithmetic, so a misread number is pointed out and not trusted.
 * Pure functions: nothing is saved here. The shopkeeper checks everything before the bill is saved.
 */
import { Cell, LabelDef, mergeClose, readLayout, rowsOf, tidy } from './page-layout';

export type { Cell } from './page-layout';
export interface ReadLine {
  name: string; hsn: string | null; unit: string | null; qtyMilli: number; pricePaise: number; discountPaise: number; gstBps: number; taxInclusive: boolean; batchNo: string | null; expiryDate: string | null;
  /** The numbers on this line do not agree with each other. */
  doubtful: boolean;
}
export interface ReadBill { supplierName: string | null; supplierGstin: string | null; supplierMobile: string | null; referenceNo: string | null; billDate: string | null; dueDate: string | null; lines: ReadLine[]; totalPaise: number | null; warnings: string[] }

const mid = (c: Cell) => c.x + c.w / 2;
const right = (c: Cell) => c.x + c.w;
const near = (a: number, b: number, slack = 0.006) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * slack);

/** "₹1,250.00", "Rs 1250/-", "1.250.00" (a comma read as a dot), "l0O" -> a number, or null. */
export function numberOf(s: string): number | null {
  let t = s.replace(/(?:₹|\bRs\b\.?|\bINR\b|\/-|%)/gi, '').replace(/\s+/g, '');
  if (!/\d/.test(t) || !/^-?[\dOoIlSB.,]+$/.test(t)) return null;
  t = t.replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/[.,]+$/, '');
  const end = /[.,](\d{1,3})$/.exec(t);
  // Two digits after the last mark are paise, whichever mark it is. Three after a comma are thousands.
  const cents = end && (end[1].length < 3 || (t[end.index] === '.' && !/[.,]/.test(t.slice(0, end.index)))) ? end : null;
  const whole = (cents ? t.slice(0, cents.index) : t).replace(/[.,]/g, '');
  const n = Number(`${whole || '0'}${cents ? `.${cents[1]}` : ''}`);
  return Number.isFinite(n) && n < 1e10 ? n : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number | string) => String(n).padStart(2, '0');
const real = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; };
/** 5/7/2026, 05-07-26, 5 Jul 2026, 2026-07-05. Day first, as bills here are written. */
export function dayOf(s: string): string | null {
  let m = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(s);
  if (m) return real(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(20\d{2}|\d{2})\b/.exec(s);
  if (m) return real(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = /\b(\d{1,2})[\s\-/.,]*([A-Za-z]{3,9})[\s\-/.,]*(20\d{2}|\d{2})\b/.exec(s);
  const mo = m ? MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) : -1;
  return m && mo >= 0 ? real(+m[3] < 100 ? 2000 + +m[3] : +m[3], mo + 1, +m[1]) : null;
}
/** "05/27", "May-27", "05/2027" on a batch: good until the last day of that month. */
function expiryOf(s: string): string | null {
  const day = dayOf(s);
  if (day) return day;
  const m = /\b(\d{1,2}|[A-Za-z]{3})[\s\-/.]*(20\d{2}|\d{2})\b/.exec(s);
  const mo = m ? (/\d/.test(m[1]) ? +m[1] : MONTHS.indexOf(m[1].toLowerCase()) + 1) : 0;
  if (!m || mo < 1 || mo > 12) return null;
  return new Date(Date.UTC(+m[2] < 100 ? 2000 + +m[2] : +m[2], mo, 0)).toISOString().slice(0, 10);
}

const SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The last character of a GSTIN is worked out from the others, so a misread one can be told apart. */
export function goodGstin(g: string) {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(g)) return false;
  const sum = [...g.slice(0, 14)].reduce((t, ch, i) => { const v = SIGNS.indexOf(ch) * (i % 2 ? 2 : 1); return t + Math.floor(v / 36) + (v % 36); }, 0);
  return SIGNS[(36 - (sum % 36)) % 36] === g[14];
}
const TO_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' };
const TO_LETTER: Record<string, string> = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' };
function gstins(rows: Cell[][]): string[] {
  const out: string[] = [];
  for (const text of rows.flatMap((r) => [...r.map((c) => c.text), r.map((c) => c.text).join('')])) {
    const t = text.toUpperCase().replace(/[^0-9A-Z]/g, '');
    for (let i = 0; i + 15 <= t.length; i++) {
      // 0 and O, 1 and I look alike; the pattern says which one belongs in each place.
      const g = [...t.slice(i, i + 15)].map((ch, n) => ((n >= 2 && n <= 6) || n === 11 || n === 13 ? (n === 13 && ch === '2' ? 'Z' : TO_LETTER[ch] ?? ch) : n < 2 || (n >= 7 && n <= 10) ? TO_DIGIT[ch] ?? ch : ch)).join('');
      if (goodGstin(g) && !out.includes(g)) out.push(g);
    }
  }
  return out;
}

// ── The table of items ──
type Col = 'sno' | 'name' | 'hsn' | 'batch' | 'exp' | 'mrp' | 'qty' | 'free' | 'unit' | 'rate' | 'disc' | 'taxable' | 'cgst' | 'sgst' | 'igst' | 'gst' | 'amount' | 'pack';
const COLS: [Col, RegExp][] = [
  ['name', /descri|particular|product|\bitems?\b|\bgoods\b|medicine|commodity/i], ['hsn', /\bhsn|\bsac\b/i], ['batch', /batch|\blot\b/i], ['exp', /^exp/i], ['mrp', /m\.?\s?r\.?\s?p/i], ['pack', /^pack/i], ['free', /^free|scheme/i],
  ['disc', /disc|^less$/i], ['taxable', /taxable/i], ['cgst', /cgst/i], ['sgst', /sgst|utgst/i], ['igst', /igst/i], ['gst', /gst|^tax\b/i],
  ['qty', /qty|quantity|^nos\.?$|^pcs\.?$/i], ['unit', /^(unit|uom|per)$/i], ['rate', /rate|price|cost/i], ['amount', /amount|\bamt\b|total|value/i], ['sno', /^(s|sr|sl)\.?\s*(no\.?)?$|^no\.?$|^#$/i],
];
const colOf = (s: string) => COLS.find(([, re]) => re.test(s))?.[0];
interface Column { col: Col; x: number; end: number; percent: boolean }

const words = (c: Cell): Cell[] => { const per = c.w / Math.max(1, c.text.length); return [...c.text.matchAll(/\S+/g)].map((m) => ({ ...c, text: m[0], x: c.x + per * m.index, w: per * m[0].length })); };

/** The columns named in a row. A box that holds two headings ("Rate Amount") is cut into both. */
function headings(row: Cell[]): Column[] {
  const out: Column[] = [];
  for (const c of row) {
    const parts = words(c);
    const kinds = new Set(parts.map((w) => colOf(w.text)).filter(Boolean));
    for (const p of kinds.size > 1 && !/taxable|name|hsn/i.test(c.text) ? parts : [c]) {
      const col = colOf(p.text);
      if (col) out.push({ col, x: p.x, end: right(p), percent: /%/.test(p.text) });
    }
  }
  return out;
}
function findTable(rows: Cell[][]): { at: number; cols: Column[] } | null {
  let best: { at: number; cols: Column[]; score: number } | null = null;
  rows.forEach((row, at) => {
    if (row.some((c) => /\d{3,}/.test(c.text))) return;
    const cols = headings(row);
    const has = (...k: Col[]) => cols.some((c) => k.includes(c.col));
    if (!has('name', 'qty') || !has('qty', 'rate') || !has('rate', 'amount', 'taxable')) return;
    const score = new Set(cols.map((c) => c.col)).size;
    if (score >= 3 && (!best || score > best.score)) best = { at, cols, score };
  });
  if (!best) return null;
  const { at, cols } = best as { at: number; cols: Column[] };
  // Headings are often two lines high ("GST" over "%"). The other line adds what this one lacks.
  for (const n of [at - 1, at + 1]) {
    const row = rows[n];
    if (!row || row.some((c) => /\d/.test(c.text)) || Math.abs(row[0].y - rows[at][0].y) > rows[at][0].h * 2.5) continue;
    for (const h of headings(row)) {
      const over = cols.find((c) => c.x < h.end && c.end > h.x);
      if (!over && !cols.some((c) => c.col === h.col)) cols.push(h);
    }
    for (const c of row) if (/^%$|rate\s*%|\(%\)/i.test(c.text)) { const over = cols.find((k) => k.x < right(c) && k.end > c.x); if (over) over.percent = true; }
  }
  return { at: rows[at + 1] && !rows[at + 1].some((c) => /\d/.test(c.text)) && headings(rows[at + 1]).length ? at + 1 : at, cols: cols.sort((a, b) => a.x - b.x) };
}

const STOP = /^(sub[\s-]*total|total|grand|taxable|[csi]gst|add\b|less\b|round|net\b|amount\s+(in|charge|payable)|rupees|bank|terms|declaration|e\s*&\s*o|for\s|authori[sz]ed|gst\s*(summary|amount)|received|balance|thank|hsn\s*(\/|summary))/i;
const UNITS: [RegExp, string][] = [[/^(pcs?|pieces?|nos?|no|ea|each|units?)$/i, 'pcs'], [/^(kgs?|kilo)$/i, 'kg'], [/^(g|gms?|grams?)$/i, 'g'], [/^(l|lt|ltrs?|litres?)$/i, 'ltr'], [/^mls?$/i, 'ml'], [/^(box|boxes|bx)$/i, 'box'], [/^(pkts?|packets?|packs?)$/i, 'pkt'], [/^(doz|dozen|dz)$/i, 'dozen'], [/^(mtrs?|m|metres?|meters?)$/i, 'm'], [/^(bags?)$/i, 'bag'], [/^(btls?|bottles?)$/i, 'bottle'], [/^(strips?|str)$/i, 'strip'], [/^(sets?|prs?|pairs?|rolls?|tins?|cans?|cases?|ctns?)$/i, '']];
const unitOf = (s?: string | null) => { const t = (s ?? '').replace(/[^A-Za-z]/g, ''); const u = UNITS.find(([re]) => re.test(t)); return u ? u[1] || t.toLowerCase().slice(0, 12) : null; };
const RATES = new Set([0, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40]);
const HALVES = new Set([0, 0.125, 0.5, 0.75, 1.5, 2.5, 3, 3.75, 6, 9, 14, 20]);

type Got = Partial<Record<Col, string>>;
/** Puts each piece of a row under the heading it sits below. */
function place(row: Cell[], cols: Column[]): Got {
  const got: Got = {};
  const name = cols.findIndex((c) => c.col === 'name');
  const edge = cols.slice(1).map((c, i) => cols[i].end + (c.x - cols[i].end) * (i === name ? 0.8 : 0.5));
  const at = (x: number) => cols[edge.filter((e) => x > e).length];
  const put = (col: Col, text: string) => { got[col] = got[col] ? `${got[col]} ${text}` : text; };
  for (const c of row) {
    const from = at(c.x), to = at(right(c));
    const text = /[A-Za-z]{2}/.test(c.text) && !unitOf(c.text);
    if (from === to || !/\s/.test(c.text)) { put(text && ['qty', 'rate', 'disc', 'amount', 'taxable', 'sno', 'mrp'].includes(at(mid(c)).col) && !/\d\s*[A-Za-z]+$/.test(c.text) && name >= 0 ? 'name' : at(mid(c)).col, c.text); continue; }
    // One box across several columns: words go where they stand, but a name is not broken at a number inside it.
    const w = words(c);
    const last = cols.indexOf(from) > name ? -1 : w.reduce((n, x, i) => (/[A-Za-z]{2}/.test(x.text) && !unitOf(x.text) ? i : n), -1);
    w.forEach((x, i) => put(name >= 0 && i <= last && at(x.x).col !== 'sno' ? 'name' : at(mid(x)).col, x.text));
  }
  return got;
}
const percentIn = (s: string | undefined, ok: Set<number>) => (s ?? '').split(/\s+/).map((x) => numberOf(x)).find((n): n is number => n !== null && ok.has(n)) ?? null;

/** Quantity, price, discount and amount of one line. Two of the first three give the third. */
function amounts(qty: number | null, rate: number | null, disc: number | null, percent: boolean, amount: number | null) {
  if (qty === null && rate && amount) { const q = amount / rate; qty = Math.abs(q - Math.round(q)) < 0.02 ? Math.round(q) : Math.round(q * 1000) / 1000; }
  if (rate === null && amount !== null && qty) return { qty, rate: Math.round((amount / qty) * 100) / 100, off: 0, doubtful: false };
  if (rate === null) return null;
  qty ??= 1;
  const gross = qty * rate;
  const ways: [number, number][] = disc ? [[rate, percent ? (gross * disc) / 100 : disc], [rate, percent ? disc : (gross * disc) / 100], [rate, disc * qty]] : [[rate, 0]];
  if (amount === null) return { qty, rate, off: ways[0][1], doubtful: false };
  for (const [r, off] of ways) if (off <= gross && near(gross - off, amount)) return { qty, rate: r, off, doubtful: false };
  // A decimal point the reader missed: 25000 for 250.00.
  for (const [r, a] of [[rate / 100, amount], [rate, amount / 100], [rate / 100, amount / 100]]) if (near(qty * r, a, 0.001)) return { qty, rate: r, off: 0, doubtful: false };
  // The amount may already have GST in it.
  for (const g of RATES) for (const [r, off] of ways) if (g && near((gross - off) * (1 + g / 100), amount, 0.003)) return { qty, rate: r, off, doubtful: false };
  return { qty, rate, off: ways[0][1] <= gross ? ways[0][1] : 0, doubtful: true };
}

function tableLines(rows: Cell[][], cols: Column[], from: number): ReadLine[] {
  const out: ReadLine[] = [];
  let last = rows[from]?.[0]?.y ?? 0;
  const percent = !!cols.find((c) => c.col === 'disc')?.percent;
  for (const row of rows.slice(from + 1)) {
    const text = row.map((c) => c.text).join(' ').replace(/^[\d.)\s]+(?=[A-Za-z])/, '');
    if (out.length && STOP.test(text)) break;
    const got = place(row, cols);
    const n = (k: Col) => { const s = got[k]; if (!s) return null; return numberOf(s) ?? s.split(/\s+/).map((x) => numberOf(x)).find((v) => v !== null) ?? numberOf(s.replace(/[A-Za-z]+\.?$/, '')) ?? null; };
    const name = (got.name ?? '').replace(/^\d{1,3}[.)]?\s+(?=[A-Za-z])/, '').replace(/[|_]+/g, ' ').trim();
    const [qty, rate, amount] = [n('qty'), n('rate'), n('taxable') ?? n('amount')];
    const values = [qty, rate, amount].filter((v) => v !== null).length;
    if (!/[A-Za-z]{2}/.test(name) || !values || (values < 2 && amount === null)) {
      const prev = out.at(-1);
      const extra = prev && row[0].y - last < row[0].h * 2.6 && !values && /[A-Za-z]/.test(text) ? text.trim() : '';
      if (prev && extra) {
        // The rest of a long name, or the batch printed under it.
        const batch = /batch\s*(?:no)?[.:\s]*([A-Z0-9-]{2,20})/i.exec(extra), exp = /exp(?:iry)?[.:\s]*([\w/-]{4,10})/i.exec(extra);
        if (batch) prev.batchNo ??= batch[1];
        if (exp) prev.expiryDate ??= expiryOf(exp[1]);
        if (!batch && !exp && prev.name.length + extra.length < 150) prev.name += ` ${extra}`;
        last = row[0].y;
      }
      continue;
    }
    const a = amounts(qty, rate, n('disc'), percent || /%/.test(got.disc ?? ''), amount);
    if (!a || a.qty <= 0) continue;
    const half = percentIn(got.cgst, HALVES) ?? percentIn(got.sgst, HALVES);
    const gst = percentIn(got.gst, RATES) ?? percentIn(got.igst, RATES) ?? (half !== null ? half * 2 : null);
    const hsn = /\d{4,8}/.exec((got.hsn ?? '').replace(/\s/g, ''))?.[0] ?? null;
    out.push({
      name: name.slice(0, 160), hsn, unit: unitOf(got.unit) ?? unitOf(/[A-Za-z]+\.?$/.exec(got.qty ?? '')?.[0]), qtyMilli: Math.round(a.qty * 1000), pricePaise: Math.round(a.rate * 100), discountPaise: Math.round(a.off * 100),
      gstBps: gst === null ? -1 : Math.round(gst * 100), taxInclusive: false, batchNo: /[A-Z0-9][A-Z0-9/-]{1,30}/i.exec(got.batch ?? '')?.[0] ?? null, expiryDate: got.exp ? expiryOf(got.exp) : null, doubtful: a.doubtful,
    });
    last = row[0].y;
  }
  return out;
}
/** A bill without headings: any row with a name and three numbers where the first two multiply to the third. */
function looseLines(rows: Cell[][]): ReadLine[] {
  const out: ReadLine[] = [];
  for (const row of rows) {
    const parts = row.flatMap(words);
    const cut = parts.reduce((n, w, i) => (/[A-Za-z]{2}/.test(w.text) && !unitOf(w.text) && (n === i - 1 || n < 0 || parts.slice(n + 1, i).length <= 1) ? i : n), -1);
    const name = parts.slice(0, cut + 1).map((w) => w.text).join(' ').replace(/^\d{1,3}[.)]?\s+/, '');
    const nums = parts.slice(cut + 1).map((w) => numberOf(w.text)).filter((n): n is number => n !== null && n > 0);
    if (!/[A-Za-z]{2}/.test(name) || STOP.test(name) || nums.length < 2) continue;
    let hit: [number, number, number] | null = null;
    for (let i = 0; i < nums.length && !hit; i++) for (let j = i + 1; j < nums.length && !hit; j++) for (let k = j + 1; k < nums.length && !hit; k++) if (near(nums[i] * nums[j], nums[k], 0.001)) hit = [nums[i], nums[j], nums[k]];
    if (!hit) continue;
    out.push({ name: name.slice(0, 160), hsn: null, unit: parts.map((w) => unitOf(w.text)).find(Boolean) ?? null, qtyMilli: Math.round(hit[0] * 1000), pricePaise: Math.round(hit[1] * 100), discountPaise: 0, gstBps: -1, taxInclusive: false, batchNo: null, expiryDate: null, doubtful: false });
  }
  return out;
}

// ── The rest of the page ──
type Field = 'no' | 'date' | 'due';
const LABELS: LabelDef<Field>[] = [
  { field: 'no', re: /^(?:(?:tax|gst|cash|sales?|purchase|retail)\s+)?(?:invoice|inv|bill|memo|voucher)\s*\.?\s*(?:no|number|num|#)\b\.?/i }, { field: 'no', re: /^invoice\s*#/i },
  { field: 'due', re: /^(?:payment\s+)?due\s*(?:date|on)?\b/i }, { field: 'date', re: /^(?:(?:invoice|inv|bill)\s*\.?\s*)?(?:date|dated|dt)\b\.?/i },
];
const BUYER = /^(bill(ed)?\s*to|buyer|ship(ped)?\s*to|consignee|customer|party|sold\s*to|m\/s\.?$|to\s*[,:]?$)/i;
const NOT_A_SHOP = /invoice|bill\b|memo|original|duplicate|triplicate|estimate|quotation|gstin|\bgst\b|phone|mobile|\bph\b|\bmob\b|e-?mail|www\.|@|\bno\b\.?\s*:|date|\broad\b|\bstreet\b|nagar|\bstate\b|page|irn|\back\b|subject to|cash\/credit|recipient/i;

export function readBill(raw: Cell[], own: { name?: string; gstin?: string | null; phone?: string | null; today: string }): ReadBill {
  const cells = raw.map((c) => ({ ...c, text: tidy(c.text) })).filter((c) => c.text && c.w > 0 && c.h > 0);
  const rows = rowsOf(mergeClose(cells));
  const warnings: string[] = [];
  const page = readLayout(cells, LABELS);

  // The supplier is printed at the top; the buyer's part starts at "Bill to".
  const buyerAt = rows.findIndex((r) => r.some((c) => BUYER.test(c.text)));
  const table = findTable(rows);
  const head = rows.slice(0, Math.max(1, Math.min(buyerAt > 0 ? buyerAt : 12, table?.at ?? 12, 14)));
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const supplierGstin = gstins(rows).find((g) => g !== own.gstin) ?? null;
  const names = head.flat().filter((c) => (c.text.match(/[A-Za-z]/g) ?? []).length >= 4 && !NOT_A_SHOP.test(c.text) && !/\d{4,}/.test(c.text) && plain(c.text) !== plain(own.name ?? ''));
  const supplierName = names.sort((a, b) => b.h - a.h || a.y - b.y)[0]?.text.replace(/^(for|m\/s\.?)\s+/i, '').slice(0, 120) ?? null;
  const phones = head.flatMap((r) => [...r.map((c) => c.text).join(' ').matchAll(/(?<!\d)(?:\+?91[\s-]?|0)?([6-9]\d{4})[\s-]?(\d{5})(?!\d)/g)].map((m) => `+91${m[1]}${m[2]}`));
  const supplierMobile = phones.find((p) => p !== own.phone) ?? null;

  const referenceNo = page.values('no').map((v) => v.split(/\s+/)[0].replace(/[^\w/.-]+$/, '')).find((v) => /^[A-Za-z0-9][\w/.-]{0,24}$/.test(v) && /\d/.test(v) && !dayOf(v)) ?? null;
  const past = (d: string | null): d is string => !!d && d <= own.today && d >= `${Number(own.today.slice(0, 4)) - 3}-01-01`;
  const billDate = page.values('date').map(dayOf).find(past) ?? rows.slice(0, table?.at ?? 14).map((r) => dayOf(r.map((c) => c.text).join(' '))).find(past) ?? null;
  const dueDate = page.values('due').map(dayOf).find((d) => !!d && !!billDate && d >= billDate) ?? null;

  let lines = table ? tableLines(rows, table.cols, table.at) : [];
  if (!lines.length) lines = looseLines(rows);

  // The total, and the GST printed under the table when the lines do not carry it.
  const foot = rows.slice((table?.at ?? 0) + 1);
  const textOf = (r: Cell[]) => r.map((c) => c.text).join(' ');
  const biggest = (r: Cell[]) => Math.max(...r.flatMap((c) => [numberOf(c.text), ...words(c).map((w) => numberOf(w.text))]).filter((n): n is number => n !== null), 0);
  const grand = foot.filter((r) => /grand\s*total|net\s*(amount|payable|total)|(invoice|bill)\s*(total|amount|value)|amount\s*payable|total\s*payable/i.test(textOf(r))).map(biggest).filter((n) => n > 0);
  const totals = foot.filter((r) => /\btotal\b/i.test(textOf(r)) && !/sub[\s-]*total/i.test(textOf(r))).map(biggest).filter((n) => n > 0);
  const net = lines.reduce((s, l) => s + (l.qtyMilli * l.pricePaise) / 1000 - l.discountPaise, 0) / 100;
  if (lines.length && lines.every((l) => l.gstBps < 0)) {
    const printed = foot.map(textOf).filter((t) => /gst/i.test(t));
    const pick = (re: RegExp, ok: Set<number>) => [...new Set(printed.filter((t) => re.test(t)).flatMap((t) => [...t.matchAll(/(\d{1,2}(?:\.\d{1,3})?)\s*%/g)].map((m) => Number(m[1]))).filter((n) => ok.has(n) && n > 0))];
    const halves = pick(/cgst/i, HALVES), full = pick(/igst/i, RATES);
    const rate = halves.length === 1 ? halves[0] * 2 : full.length === 1 ? full[0] : null;
    if (rate !== null) for (const l of lines) l.gstBps = Math.round(rate * 100);
    else if (halves.length > 1 || full.length > 1) warnings.push('This bill has more than one GST rate and does not say which item has which. Set the GST on each line.');
  }
  for (const l of lines) l.gstBps = Math.max(0, l.gstBps);
  const withTax = lines.reduce((s, l) => s + ((l.qtyMilli * l.pricePaise) / 1000 - l.discountPaise) * (1 + l.gstBps / 10000), 0) / 100;
  const seen = [...grand, ...totals];
  const total = seen.find((t) => near(t, withTax, 0.002)) ?? seen.find((t) => near(t, net, 0.002)) ?? (grand.length ? Math.max(...grand) : totals.length ? Math.max(...totals) : null);
  if (total !== null && lines.length) {
    if (!near(total, withTax, 0.002) && near(total, net, 0.002) && lines.some((l) => l.gstBps)) for (const l of lines) l.taxInclusive = true;
    else if (!near(total, withTax, 0.002)) warnings.push(`The lines come to ₹${withTax.toFixed(2)} but the bill says ₹${total.toFixed(2)}. Something may be missing or misread.`);
  }
  if (lines.some((l) => l.doubtful)) warnings.push('On the marked lines, quantity times price does not match the amount printed. Check them against the paper.');
  return { supplierName, supplierGstin, supplierMobile, referenceNo, billDate, dueDate, lines, totalPaise: total === null ? null : Math.round(total * 100), warnings };
}

// ── Finding the shop's own item for a printed name ──
const units: Record<string, string> = { gm: 'g', gms: 'g', gram: 'g', grams: 'g', kgs: 'kg', ltr: 'l', ltrs: 'l', litre: 'l', lt: 'l', pcs: '', pc: '', nos: '' };
const normal = (s: string) => s.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9.]+/).map((w) => units[w] ?? w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
function pairs(w: string[]) { const s = w.filter((x) => !/^\d/.test(x)).join(' '); const out = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const p = s.slice(i, i + 2); out.set(p, (out.get(p) ?? 0) + 1); } return out; }
const sizes = (w: string[]) => w.filter((v) => /^\d/.test(v)).map(Number).sort((m, n) => m - n).join(' ');
const many = (p: Map<string, number>) => { let n = 0; for (const v of p.values()) n += v; return n; };
/**
 * Finds the most alike of many names, 0 to 1. Different sizes ("100 g" and "200 g") are never the same thing.
 * The names are listed by their letter pairs once, so a shop with thousands of items does not hold up the server.
 */
export function matcher(names: string[]) {
  const kept: { all: number; size: string }[] = [], where = new Map<string, number[]>();
  names.forEach((name, i) => {
    const w = normal(name), p = pairs(w);
    kept.push({ all: many(p), size: sizes(w) });
    for (const [k, n] of p) { const at = where.get(k); if (at) at.push(i, n); else where.set(k, [i, n]); }
  });
  return (name: string) => {
    const w = normal(name), p = pairs(w), all = many(p), size = sizes(w), both = new Uint16Array(names.length);
    for (const [k, n] of p) { const at = where.get(k) ?? []; for (let i = 0; i < at.length; i += 2) both[at[i]] += Math.min(n, at[i + 1]); }
    let best = { at: -1, score: 0 };
    for (let i = 0; i < both.length; i++) {
      if (!both[i]) continue;
      const k = kept[i], score = ((2 * both[i]) / (all + k.all)) * (size === k.size ? 1 : size && k.size ? 0.5 : 0.85);
      if (score > best.score) best = { at: i, score };
    }
    return best;
  };
}
export const alike = (a: string, b: string) => matcher([b])(a).score;
