import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Db, Row } from './common/db';
import { SheetRow, readSheet } from './common/sheet';
import { MAX_PAISE, todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, PAGE, like } from './core.service';
import { MAX_QTY, OldBillsQuery } from './dto';
import { StockService } from './stock.service';

/** What each kind of file can hold, with the headings other apps use for it. The first heading that matches is taken. */
const FIELDS = {
  items: {
    name: ['item name', 'product name', 'name', 'item', 'product', 'description', 'particulars'], salePrice: ['sale price', 'selling price', 'sales price', 'mrp', 'retail price', 'rate', 'price'], purchasePrice: ['purchase price', 'cost price', 'buying price', 'cost'],
    stock: ['current stock quantity', 'opening stock quantity', 'opening quantity', 'opening stock', 'current stock', 'stock quantity', 'closing stock', 'available stock', 'stock', 'quantity', 'qty'], unit: ['base unit', 'primary unit', 'unit', 'uom', 'uqc'], hsn: ['hsn/sac', 'hsn code', 'hsn', 'sac'],
    gst: ['gst rate', 'tax rate', 'gst %', 'gst', 'tax'], barcode: ['barcode', 'bar code', 'ean', 'upc'], sku: ['sku', 'item code', 'product code', 'code'], category: ['category', 'item group', 'group'], lowStock: ['low stock', 'minimum stock', 'min stock', 'reorder level', 'reorder'],
  },
  bills: {
    number: ['invoice no', 'invoice number', 'bill no', 'bill number', 'ref no', 'reference no', 'voucher no', 'invoice', 'number', 'bill'], date: ['invoice date', 'bill date', 'transaction date', 'date'], party: ['party name', 'customer name', 'supplier name', 'customer', 'supplier', 'party', 'name'],
    total: ['total amount', 'invoice amount', 'bill amount', 'grand total', 'net amount', 'invoice total', 'total', 'amount'], paid: ['received/paid amount', 'received amount', 'paid amount', 'amount received', 'amount paid', 'received', 'paid'], left: ['balance due', 'balance amount', 'due amount', 'balance', 'due', 'unpaid'],
    item: ['item name', 'product name', 'item', 'product'], qty: ['quantity', 'qty'], rate: ['unit price', 'rate', 'price'],
  },
} as const;
export type ImportKind = keyof typeof FIELDS;
const MUST: Record<ImportKind, string[]> = { items: ['name'], bills: ['number', 'date', 'total'] };
const MOST = { items: 2000, bills: 10_000 };
const SHOW = 50;

const tidy = (s: string) => s.toLowerCase().replace(/[^a-z0-9%/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Which column holds what. A heading that is exactly right wins over one that only starts with it or has it inside. */
function guess(kind: ImportKind, head: string[]) {
  const out: Record<string, number> = {}, names = head.map(tidy), used = new Set<number>();
  for (const same of [(h: string, w: string) => h === w, (h: string, w: string) => h.startsWith(`${w} `) || h.endsWith(` ${w}`), (h: string, w: string) => ` ${h} `.includes(` ${w} `)]) {
    for (const [field, list] of Object.entries(FIELDS[kind])) {
      if (field in out) continue;
      for (const w of list) { const i = names.findIndex((h, n) => h && !used.has(n) && same(h, w)); if (i >= 0) { out[field] = i; used.add(i); break; } }
    }
  }
  return out;
}

/** "₹ 1,200.50 Dr" -> 120050. An empty cell is null, and words where a number belongs are a mistake. */
function paise(s: string, what: string): number | null {
  const n = number(s, what);
  if (n === null) return null;
  if (n < 0 || n * 100 > MAX_PAISE) throw new Error(`${what} "${s}" is not an amount`);
  return Math.round(n * 100);
}
function number(s: string, what: string): number | null {
  const t = s.replace(/₹|rs\.?|inr|,|\s|\/-|(?:dr|cr)\.?$/gi, '');
  if (!t || t === '-') return null;
  if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Error(`${what} "${s.slice(0, 30)}" is not a number`);
  return Number(t);
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Day first, as written in India. Only when that cannot be a date is the month tried first. */
function day(s: string): string {
  const t = s.trim().split(/[ T]\d{1,2}:/)[0];
  let y = 0, m = 0, d = 0;
  let x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (x) [y, m, d] = x.slice(1).map(Number);
  else if ((x = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/.exec(t))) { [d, m, y] = x.slice(1).map(Number); if (m > 12 && d <= 12) [d, m] = [m, d]; }
  else if ((x = /^(\d{1,2})[-/. ]?([a-z]{3})[a-z]*[-/., ]*(\d{2}|\d{4})$/i.exec(t))) { d = Number(x[1]); m = MONTHS.indexOf(x[2].toLowerCase()) + 1; y = Number(x[3]); }
  if (y && y < 100) y += 2000;
  const out = new Date(Date.UTC(y, m - 1, d));
  if (y < 2000 || y > 2099 || out.getUTCMonth() !== m - 1 || out.getUTCDate() !== d) throw new Error(s ? `Date "${s.slice(0, 30)}" is not clear` : 'The date is missing');
  const iso = out.toISOString().slice(0, 10);
  if (iso > todayIST()) throw new Error(`Date ${iso} has not come yet`);
  return iso;
}
const short = (s: string, most: number, what: string) => { if (s.length > most) throw new Error(`${what} is longer than ${most} letters`); return s || null; };

interface Problem { row: number; name: string; reason: string }

/** Items and old bills from the app a shop used before. The file is checked and shown first; nothing is saved until the shopkeeper says so. */
@Injectable()
export class ImportingService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly stock: StockService) {}

  /** Finds the headings, reads the rows, and saves them when asked. The same file is sent each time, so nothing waits on the server in between. */
  async run(c: Ctx, kind: ImportKind, file: Buffer | undefined, o: { columns?: string; save?: string; type?: string }) {
    const all = readSheet(file);
    if (all.length < 2) throw new BadRequestException('This file has no rows. The first row should hold the headings, such as Name and Price.');
    // Exports often begin with the shop's name and a date range. The headings are the row where most of them are known.
    const top = all.slice(0, 15).map((r, i) => ({ i, known: Object.keys(guess(kind, r.cells)).length })).sort((a, b) => b.known - a.known || a.i - b.i)[0];
    const at = top.known ? top.i : 0, head = all[at].cells.slice(0, 60), rows = all.slice(at + 1);
    if (rows.length > MOST[kind]) throw new BadRequestException(`Choose a file with up to ${MOST[kind].toLocaleString('en-IN')} rows, or split it in two`);
    const columns = this.columns(kind, head, o.columns);
    const need = MUST[kind].filter((f) => columns[f] === undefined);
    const base = { headings: head, columns, fields: Object.keys(FIELDS[kind]), must: MUST[kind], rowCount: rows.length };
    if (need.length) return { ...base, need, ready: [], readyCount: 0, problems: [], problemCount: 0 };
    const get = (r: string[], f: string) => (columns[f] === undefined ? '' : r[columns[f]] ?? '');
    const done = kind === 'items' ? await this.items(c, rows, get, o.save === 'true') : await this.bills(c, rows, get, o.type === 'PURCHASE' ? 'PURCHASE' : 'SALE', o.save === 'true');
    return { ...base, need, ...done, ready: done.ready.slice(0, SHOW), readyCount: done.ready.length, problems: done.problems.slice(0, SHOW), problemCount: done.problems.length };
  }
  private columns(kind: ImportKind, head: string[], given?: string): Record<string, number> {
    if (!given) return guess(kind, head);
    let v: unknown;
    try { v = JSON.parse(given); } catch { v = null; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new BadRequestException('Choose which column holds what');
    return Object.fromEntries(Object.entries(v).filter(([f, i]) => f in FIELDS[kind] && Number.isInteger(i) && (i as number) >= 0 && (i as number) < head.length)) as Record<string, number>;
  }

  private async items(c: Ctx, rows: SheetRow[], get: (r: string[], f: string) => string, save: boolean) {
    const have = await this.db.q(`SELECT lower(name) AS name, barcode FROM khata.items WHERE business_id=$1 AND archived_at IS NULL`, [c.bid]);
    const names = new Set(have.map((i) => i.name)), codes = new Set(have.map((i) => i.barcode).filter(Boolean));
    const ready: Row[] = [], problems: Problem[] = [];
    for (const { at, cells: r } of rows) {
      const name = get(r, 'name');
      try {
        if (!name) throw new Error('The name is missing');
        short(name, 160, 'The name');
        const barcode = get(r, 'barcode') || null, hsn = get(r, 'hsn').replace(/\D/g, ''), gst = /\d+(\.\d+)?/.exec(get(r, 'gst'))?.[0], stock = number(get(r, 'stock'), 'Stock') ?? 0, low = number(get(r, 'lowStock'), 'Low stock') ?? 0;
        if (names.has(name.toLowerCase())) throw new Error('You already have an item with this name');
        if (barcode && !/^[\x21-\x7e]{3,48}$/.test(barcode)) throw new Error(`Barcode "${barcode.slice(0, 30)}" is not valid`);
        if (barcode && codes.has(barcode)) throw new Error('You already have an item with this barcode');
        if (gst && Number(gst) > 100) throw new Error(`GST "${get(r, 'gst')}" is not a rate`);
        if (Math.max(Math.abs(stock), low) * 1000 > MAX_QTY || low < 0) throw new Error('The stock is too large');
        const item = {
          name, salePricePaise: paise(get(r, 'salePrice'), 'Sale price') ?? 0, purchasePricePaise: paise(get(r, 'purchasePrice'), 'Purchase price') ?? 0, unit: short(get(r, 'unit').toLowerCase(), 12, 'The unit') ?? 'pcs', hsn: hsn.length >= 4 && hsn.length <= 8 ? hsn : null,
          gstBps: gst ? Math.round(Number(gst) * 100) : 0, barcode, sku: short(get(r, 'sku'), 60, 'The code'), category: short(get(r, 'category'), 60, 'The category'), lowStockMilli: Math.round(low * 1000), openingMilli: Math.max(0, Math.round(stock * 1000)),
        };
        names.add(name.toLowerCase());
        if (barcode) codes.add(barcode);
        ready.push(item);
        // The item is still good, so it is brought in and pointed out.
        if (stock < 0) problems.push({ row: at, name, reason: `Stock is ${stock}. It comes in as 0.` });
      } catch (e) { problems.push({ row: at, name, reason: (e as Error).message }); }
    }
    if (save && ready.length) await this.db.tx(async (m) => {
      const moves = [];
      for (const { openingMilli, ...i } of ready) {
        const { id } = await this.db.insert('khata.items', { ...i, businessId: c.bid }, m);
        if (openingMilli) moves.push({ itemId: id as string, qtyMilli: openingMilli as number, reason: 'OPENING' as const, note: 'Opening stock', moveDate: todayIST() });
      }
      if (moves.length) await this.stock.move(c, m, moves);
      await this.core.log(c, 'item.import', `Brought in ${ready.length} items from a file`, m);
    });
    return { ready, problems, saved: save ? ready.length : null };
  }

  /** One bill may take several rows, one for each item in it. Rows with the same number and date belong together. */
  private async bills(c: Ctx, rows: SheetRow[], get: (r: string[], f: string) => string, kind: 'SALE' | 'PURCHASE', save: boolean) {
    const [old, people] = await Promise.all([
      this.db.q(`SELECT number, bill_date FROM khata.old_bills WHERE business_id=$1 AND kind=$2`, [c.bid, kind]),
      this.db.q(`SELECT lower(name) AS name, min(id::text)::uuid AS id FROM khata.parties WHERE business_id=$1 AND type=$2 AND archived_at IS NULL GROUP BY 1 HAVING count(*)=1`, [c.bid, kind === 'SALE' ? 'CUSTOMER' : 'SUPPLIER']),
    ]);
    const have = new Set(old.map((b) => `${b.number}|${b.billDate}`)), ids = new Map(people.map((p) => [p.name, p.id]));
    const found = new Map<string, Row & { row: number }>(), problems: Problem[] = [];
    let last: string | null = null;
    for (const { at, cells: r } of rows) {
      const name = get(r, 'number') || get(r, 'party');
      try {
        const item = get(r, 'item');
        const line = item ? { name: item.slice(0, 160), qtyMilli: Math.round((number(get(r, 'qty'), 'Quantity') ?? 1) * 1000), pricePaise: paise(get(r, 'rate'), 'Price') } : null;
        // Only the item is filled in: another line of the bill above.
        if (!get(r, 'number') && line && last) { found.get(last)!.lines.push(line); continue; }
        last = null;
        const no = get(r, 'number');
        if (/^(grand )?total/i.test(no || get(r, 'date') || get(r, 'party'))) continue;
        if (!no) throw new Error('The bill number is missing');
        short(no, 40, 'The bill number');
        const billDate = day(get(r, 'date')), key = `${no}|${billDate}`, total = paise(get(r, 'total'), 'Total'), partyName = short(get(r, 'party'), 120, 'The name') ?? 'Walk-in';
        if (have.has(key)) throw new Error('This bill was already brought in');
        const before = found.get(key);
        if (before) { if (line) before.lines.push(line); last = key; continue; }
        if (total === null) throw new Error('The total is missing');
        const paid = paise(get(r, 'paid'), 'Paid'), left = paise(get(r, 'left'), 'Balance');
        found.set(key, { row: at, kind, number: no, billDate, partyId: ids.get(partyName.toLowerCase()) ?? null, partyName, totalPaise: total, paidPaise: paid ?? (left === null ? null : Math.max(0, total - left)), lines: line ? [line] : [] });
        last = key;
      } catch (e) { problems.push({ row: at, name, reason: (e as Error).message }); }
    }
    const ready = [...found.values()].map(({ row, ...b }) => ({ ...b, lines: b.lines.slice(0, 200) })) as Row[];
    if (save && ready.length) await this.db.tx(async (m) => {
      const loadId = randomUUID();
      for (let i = 0; i < ready.length; i += 500) {
        await this.db.q(`INSERT INTO khata.old_bills (business_id, load_id, kind, number, bill_date, party_id, party_name, total_paise, paid_paise, lines, created_by)
          SELECT $1, $2, $3, x.number, x."billDate", x."partyId", x."partyName", x."totalPaise", x."paidPaise", x.lines, $4 FROM jsonb_to_recordset($5::jsonb) AS x(number text, "billDate" date, "partyId" uuid, "partyName" text, "totalPaise" bigint, "paidPaise" bigint, lines jsonb)
          ON CONFLICT (business_id, kind, number, bill_date) DO NOTHING`, [c.bid, loadId, kind, c.uid, JSON.stringify(ready.slice(i, i + 500))], m);
      }
      await this.core.log(c, 'oldbills.import', `Brought in ${ready.length} old ${kind === 'SALE' ? 'sale' : 'purchase'} bills`, m);
    });
    return { ready, problems, saved: save ? ready.length : null };
  }

  async oldBills(c: Ctx, q: OldBillsQuery) {
    const [rows, loads] = await Promise.all([
      this.db.q(`SELECT id, kind, number, bill_date, party_id, party_name, total_paise, paid_paise, lines FROM khata.old_bills WHERE business_id=$1 AND ($2::text IS NULL OR number ILIKE $2 OR party_name ILIKE $2) AND ($3::uuid IS NULL OR party_id=$3) AND ($4::text IS NULL OR kind=$4)
        ORDER BY bill_date DESC, number DESC LIMIT ${PAGE} OFFSET $5`, [c.bid, like(q.q), q.partyId ?? null, q.kind ?? null, q.offset ?? 0]),
      this.db.q(`SELECT load_id AS id, min(created_at) AS created_at, min(kind) AS kind, count(*) AS bill_count, COALESCE(sum(total_paise),0)::bigint AS total_paise FROM khata.old_bills WHERE business_id=$1 GROUP BY load_id ORDER BY 2 DESC LIMIT 20`, [c.bid]),
    ]);
    return { rows, loads };
  }
  /** Takes out everything one file brought in, when it was the wrong one. Balances and stock never came from it. */
  async dropLoad(c: Ctx, loadId: string) {
    const n = (await this.db.one(`WITH gone AS (DELETE FROM khata.old_bills WHERE business_id=$1 AND load_id=$2 RETURNING 1) SELECT count(*) AS n_count FROM gone`, [c.bid, loadId]))!.nCount;
    if (!n) throw new NotFoundException('These old bills were already removed');
    await this.core.log(c, 'oldbills.remove', `Took out ${n} old bills`);
    return this.oldBills(c, {});
  }
}
