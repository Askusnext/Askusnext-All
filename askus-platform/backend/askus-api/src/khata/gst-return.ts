import { stream } from 'exceljs';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Injectable, BadRequestException } from '@nestjs/common';
import { Db, Row } from './common/db';
import { monthDay, addDays } from './common/util';
import { Ctx } from './access';

export const STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram', 16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal',
  20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh', 24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala', 33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh', 97: 'Other Territory',
};
/** Units as the return names them. One that is not here goes in as OTH. */
const UQC: Record<string, string> = {
  pcs: 'PCS-PIECES', pc: 'PCS-PIECES', piece: 'PCS-PIECES', nos: 'NOS-NUMBERS', no: 'NOS-NUMBERS', kg: 'KGS-KILOGRAMS', kgs: 'KGS-KILOGRAMS', g: 'GMS-GRAMMES', gm: 'GMS-GRAMMES', l: 'LTR-LITRES', ltr: 'LTR-LITRES', ml: 'MLT-MILILITRE', m: 'MTR-METERS', mtr: 'MTR-METERS', box: 'BOX-BOX', pack: 'PAC-PACKS', dozen: 'DOZ-DOZENS',
  bag: 'BAG-BAGS', bottle: 'BTL-BOTTLES', pair: 'PRS-PAIRS', set: 'SET-SETS', roll: 'ROL-ROLLS', bundle: 'BDL-BUNDLES', can: 'CAN-CANS', carton: 'CTN-CARTONS', sqft: 'SQF-SQUARE FEET', ton: 'TON-TONNES', quintal: 'QTL-QUINTAL',
};
/** A sale to another state, to someone without a GSTIN, is listed by itself above this. It was 2.5 lakh until July 2024. */
const LARGE = (day: string) => (day < '2024-08-01' ? 2_50_000_00 : 1_00_000_00);
const RATE = 'Applicable % of Tax Rate';

type Cell = string | number;
interface Sheet { name: string; about: string; head: string[]; rows: Cell[][]; totals: [string, Cell][] }
const money = (p: number) => Math.round(p) / 100;
const place = (code: string | null) => (code ? `${code}-${STATES[code] ?? ''}` : '');
const date = (d: string) => `${d.slice(8)}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;
const sum = (rows: Row[], k: string) => rows.reduce((n, r) => n + (r[k] as number), 0);

/**
 * One month's sales, sorted the way GSTR-1 asks for them. It is a help for the accountant who files the return, and it points out
 * what this app cannot know. It does not file anything.
 */
@Injectable()
export class GstReturnService {
  constructor(private readonly db: Db) {}

  async build(c: Ctx, month: string) {
    const from = `${month}-01`, to = addDays(monthDay(from, 1, 1), -1);
    const shop = (await this.db.one(`SELECT name, gstin, state_code FROM khata.businesses WHERE id=$1`, [c.bid]))!;
    if (!shop.gstin) throw new BadRequestException('Add your GSTIN in Shop details first. Only a shop with a GSTIN files this return.');
    const own: string = shop.stateCode ?? shop.gstin.slice(0, 2);
    const [bills, docs, buys] = await Promise.all([
      this.db.q(`SELECT b.id, b.type, b.number, b.bill_date, b.party_name, b.party_gstin, COALESCE(b.state_code, left(b.party_gstin, 2), $4) AS state_code, b.interstate, b.total_paise, l.name AS item_name, l.hsn, l.unit, l.qty_milli, l.gst_bps, l.taxable_paise, l.cgst_paise, l.sgst_paise, l.igst_paise, l.total_paise AS line_paise
        FROM khata.bills b JOIN khata.bill_lines l ON l.bill_id=b.id WHERE b.business_id=$1 AND b.type IN ('SALE','SALE_RETURN') AND b.cancelled_at IS NULL AND b.bill_date BETWEEN $2 AND $3 ORDER BY b.bill_date, b.created_at, b.id, l.position`, [c.bid, from, to, own]),
      this.db.q(`SELECT type, regexp_replace(number, '\\d+$', '') AS series, (array_agg(number ORDER BY length(number), number))[1] AS first, (array_agg(number ORDER BY length(number) DESC, number DESC))[1] AS last, count(*) AS total_count, count(cancelled_at) AS cancelled_count
        FROM khata.bills WHERE business_id=$1 AND type IN ('SALE','SALE_RETURN') AND bill_date BETWEEN $2 AND $3 GROUP BY 1,2 ORDER BY 1,2`, [c.bid, from, to]),
      this.db.one(`SELECT COALESCE(sum(CASE type WHEN 'PURCHASE' THEN taxable_paise ELSE -taxable_paise END),0)::bigint AS taxable_paise, COALESCE(sum(CASE type WHEN 'PURCHASE' THEN igst_paise ELSE -igst_paise END),0)::bigint AS igst_paise, COALESCE(sum(CASE type WHEN 'PURCHASE' THEN cgst_paise ELSE -cgst_paise END),0)::bigint AS cgst_paise, COALESCE(sum(CASE type WHEN 'PURCHASE' THEN sgst_paise ELSE -sgst_paise END),0)::bigint AS sgst_paise
        FROM khata.bills WHERE business_id=$1 AND type IN ('PURCHASE','PURCHASE_RETURN') AND cancelled_at IS NULL AND bill_date BETWEEN $2 AND $3`, [c.bid, from, to]),
    ]);

    const add = (map: Map<string, Row>, key: string, first: Row, more: Record<string, number>) => { const r = map.get(key) ?? { ...first, ...Object.fromEntries(Object.keys(more).map((k) => [k, 0])) }; for (const [k, v] of Object.entries(more)) r[k] += v; map.set(key, r); };
    const b2b = new Map<string, Row>(), b2cl = new Map<string, Row>(), b2cs = new Map<string, Row>(), cdnr = new Map<string, Row>(), cdnur = new Map<string, Row>(), exempt = new Map<string, Row>(), hsnB = new Map<string, Row>(), hsnC = new Map<string, Row>();
    for (const l of bills) {
      const back = l.type === 'SALE_RETURN', sign = back ? -1 : 1, large = l.interstate && l.totalPaise > LARGE(l.billDate), key = `${l.id}|${l.gstBps}`, v = { taxablePaise: l.taxablePaise };
      // Nil rated lines have their own table and are left out of the others, but every line counts by its HSN.
      if (!l.gstBps) add(exempt, `${l.interstate}|${!!l.partyGstin}`, l, { amountPaise: sign * l.taxablePaise });
      else if (l.partyGstin) add(back ? cdnr : b2b, key, l, v);
      else if (large) add(back ? cdnur : b2cl, key, l, v);
      else add(b2cs, `${l.stateCode}|${l.gstBps}`, l, { taxablePaise: sign * l.taxablePaise });
      const service = /^99/.test(l.hsn ?? ''), uqc = service ? 'NA' : UQC[l.unit.toLowerCase()] ?? 'OTH-OTHERS';
      add(l.partyGstin ? hsnB : hsnC, `${l.hsn ?? ''}|${uqc}|${l.gstBps}`, { ...l, uqc }, { qty: service ? 0 : sign * l.qtyMilli, valuePaise: sign * l.linePaise, taxablePaise: sign * l.taxablePaise, igstPaise: sign * l.igstPaise, cgstPaise: sign * l.cgstPaise, sgstPaise: sign * l.sgstPaise });
    }
    const list = (m: Map<string, Row>) => [...m.values()], rate = (r: Row) => r.gstBps / 100;
    const count = (rows: Row[], k = 'number') => new Set(rows.map((r) => r[k])).size;
    /** The value of a bill counts once, however many rates it has. */
    const value = (rows: Row[]) => money([...new Map(rows.map((r) => [r.id, r.totalPaise as number])).values()].reduce((a, n) => a + n, 0));
    const sheet = (name: string, about: string, head: string[], rows: Cell[][], totals: [string, Cell][]): Sheet => ({ name, about, head, rows, totals });
    const taxable = (rows: Row[]): [string, Cell] => ['Total Taxable Value', money(sum(rows, 'taxablePaise'))];
    const B = list(b2b), L = list(b2cl), S = list(b2cs), R = list(cdnr), U = list(cdnur);
    const hsn = (name: string, about: string, rows: Row[]) => sheet(name, about, ['HSN', 'Description', 'UQC', 'Total Quantity', 'Total Value', 'Rate', 'Taxable Value', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Cess Amount'],
      rows.sort((a, b) => (a.hsn ?? '').localeCompare(b.hsn ?? '') || a.gstBps - b.gstBps).map((r) => [r.hsn ?? '', r.hsn ? '' : r.itemName.slice(0, 30), r.uqc, r.qty / 1000, money(r.valuePaise), rate(r), money(r.taxablePaise), money(r.igstPaise), money(r.cgstPaise), money(r.sgstPaise), 0]),
      [['No. of HSN', count(rows, 'hsn')], ['Total Value', money(sum(rows, 'valuePaise'))], taxable(rows), ['Total Integrated Tax', money(sum(rows, 'igstPaise'))], ['Total Central Tax', money(sum(rows, 'cgstPaise'))], ['Total State/UT Tax', money(sum(rows, 'sgstPaise'))]]);
    const EX: [boolean, boolean, string][] = [[true, true, 'Inter-State supplies to registered persons'], [false, true, 'Intra-State supplies to registered persons'], [true, false, 'Inter-State supplies to unregistered persons'], [false, false, 'Intra-State supplies to unregistered persons']];
    const nil = EX.map(([inter, reg, label]) => ({ label, amountPaise: (exempt.get(`${inter}|${reg}`)?.amountPaise as number) ?? 0 }));
    const sheets = [
      sheet('b2b,sez,de', 'Sales to buyers with a GSTIN (table 4)', ['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Reverse Charge', RATE, 'Invoice Type', 'E-Commerce GSTIN', 'Rate', 'Taxable Value', 'Cess Amount'],
        B.map((r) => [r.partyGstin, r.partyName, r.number, date(r.billDate), money(r.totalPaise), place(r.stateCode), 'N', '', 'Regular B2B', '', rate(r), money(r.taxablePaise), 0]), [['No. of Recipients', count(B, 'partyGstin')], ['No. of Invoices', count(B)], ['Total Invoice Value', value(B)], taxable(B)]),
      sheet('b2cl', 'Large sales to other states, buyers without a GSTIN (table 5)', ['Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', RATE, 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
        L.map((r) => [r.number, date(r.billDate), money(r.totalPaise), place(r.stateCode), '', rate(r), money(r.taxablePaise), 0, '']), [['No. of Invoices', count(L)], ['Total Invoice Value', value(L)], taxable(L)]),
      sheet('b2cs', 'All other sales to buyers without a GSTIN, less their returns (table 7)', ['Type', 'Place Of Supply', RATE, 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
        S.sort((a, b) => a.stateCode.localeCompare(b.stateCode) || a.gstBps - b.gstBps).map((r) => ['OE', place(r.stateCode), '', rate(r), money(r.taxablePaise), 0, '']), [taxable(S)]),
      sheet('cdnr', 'Returns from buyers with a GSTIN (table 9B)', ['GSTIN/UIN of Recipient', 'Receiver Name', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Reverse Charge', 'Note Supply Type', 'Note Value', RATE, 'Rate', 'Taxable Value', 'Cess Amount'],
        R.map((r) => [r.partyGstin, r.partyName, r.number, date(r.billDate), 'C', place(r.stateCode), 'N', 'Regular B2B', money(r.totalPaise), '', rate(r), money(r.taxablePaise), 0]), [['No. of Recipients', count(R, 'partyGstin')], ['No. of Notes', count(R)], ['Total Note Value', value(R)], taxable(R)]),
      sheet('cdnur', 'Large returns from other states, buyers without a GSTIN (table 9B)', ['UR Type', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Note Value', RATE, 'Rate', 'Taxable Value', 'Cess Amount'],
        U.map((r) => ['B2CL', r.number, date(r.billDate), 'C', place(r.stateCode), money(r.totalPaise), '', rate(r), money(r.taxablePaise), 0]), [['No. of Notes', count(U)], ['Total Note Value', value(U)], taxable(U)]),
      sheet('exemp', 'Sales at 0% (table 8)', ['Description', 'Nil Rated Supplies', 'Exempted(other than nil rated/non GST supply)', 'Non-GST Supplies'], nil.map((r) => [r.label, money(r.amountPaise), 0, 0]), [['Total Nil Rated Supplies', money(sum(nil, 'amountPaise'))]]),
      hsn('hsn(b2b)', 'By HSN, buyers with a GSTIN (table 12)', list(hsnB)), hsn('hsn(b2c)', 'By HSN, buyers without a GSTIN (table 12)', list(hsnC)),
      sheet('docs', 'Bill numbers used (table 13)', ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'], docs.map((d) => [d.type === 'SALE' ? 'Invoices for outward supply' : 'Credit Note', d.first, d.last, d.totalCount, d.cancelledCount]), [['Total Number', sum(docs, 'totalCount')], ['Total Cancelled', sum(docs, 'cancelledCount')]]),
    ];

    // What a person has to look at before this can be filed.
    const names = (rows: Row[]) => { const n = [...new Set(rows.map((r) => r.number as string))]; return `${n.slice(0, 5).join(', ')}${n.length > 5 ? ` and ${n.length - 5} more` : ''}`; };
    const checks: { title: string; text: string }[] = [];
    const check = (rows: Row[], title: string, text: string) => { if (rows.length) checks.push({ title, text: `${text} Bills: ${names(rows)}.` }); };
    check(bills.filter((l) => !l.hsn), 'Items without an HSN code', 'Add the code to the item, then to the bill. The return needs 4 digits, or 6 when your sales are above ₹5 crore a year.');
    check(bills.filter((l) => l.partyGstin === shop.gstin), 'Bills with your own GSTIN as the buyer', 'Correct the GSTIN of the customer.');
    check(bills.filter((l) => l.number.length > 16), 'Bill numbers longer than 16 letters', 'The return takes up to 16. Make the bill prefix shorter.');
    check(bills.filter((l) => l.type === 'SALE' && l.partyGstin && l.stateCode !== l.partyGstin.slice(0, 2)), 'Place of supply differs from the buyer\'s GSTIN', 'This can be right, for goods sent to another state. Please look once.');
    check(bills.filter((l) => l.type === 'SALE_RETURN' && !l.partyGstin && l.interstate), 'Returns from other states without a GSTIN', 'They are taken off this month\'s sales unless the return itself is large. If the first bill was above the limit, list it as a note.');
    if (nil.some((r) => r.amountPaise)) checks.push({ title: 'Items sold at 0%', text: 'They are listed as nil rated. If some are exempt or outside GST, move their amount to that column.' });
    checks.push({ title: 'Not in this app', text: 'Sales through Amazon, Flipkart and the like, exports, supplies to SEZ, advances, cess and reverse charge. Add them if you have any.' });

    const tax = { taxablePaise: 0, igstPaise: 0, cgstPaise: 0, sgstPaise: 0 };
    for (const l of bills) for (const k of Object.keys(tax) as (keyof typeof tax)[]) tax[k] += (l.type === 'SALE' ? 1 : -1) * l[k];
    return { month, from, to, shop: { name: shop.name, gstin: shop.gstin }, billCount: count(bills), sales: tax, purchases: buys!, checks, sheets };
  }
  /** What the page shows. The rows themselves are in the file. */
  async view(c: Ctx, month: string) {
    const { sheets, ...r } = await this.build(c, month);
    return { ...r, tables: sheets.map((s) => ({ name: s.name, about: s.about, rowCount: s.rows.length, totals: s.totals })) };
  }
  async file(c: Ctx, month: string): Promise<Buffer> {
    const { sheets } = await this.build(c, month), dir = await mkdtemp(join(tmpdir(), 'khata-gst-')), filename = join(dir, 'gst.xlsx');
    try {
      const book = new stream.xlsx.WorkbookWriter({ filename, useStyles: true });
      for (const s of sheets) {
        const ws = book.addWorksheet(s.name);
        ws.columns = s.head.map((h) => ({ width: Math.max(12, Math.min(34, h.length + 3)) }));
        // The offline tool's own file keeps three lines above the headings: the title, the names of the totals, and the totals.
        ws.addRow([`Summary: ${s.about}`]).commit();
        ws.addRow(s.totals.map(([n]) => n)).commit();
        ws.addRow(s.totals.map(([, v]) => v)).commit();
        const head = ws.addRow(s.head);
        head.font = { bold: true };
        head.commit();
        for (const r of s.rows) ws.addRow(r).commit();
        ws.commit();
      }
      await book.commit();
      return await readFile(filename);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }
}
