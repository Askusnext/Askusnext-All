import { deflateRawSync } from 'zlib';
import { Workbook } from 'exceljs';
import { start } from './setup';
import { todayIST } from '../../src/khata/common/util';

type Shop = Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof start>>['login']>>['shop']>>;
let t: Awaited<ReturnType<typeof start>>, me: Awaited<ReturnType<typeof t.login>>, shop: Shop;
const D = '2026-05-10', id: Record<string, string> = {};
const line = (o: object = {}) => ({ name: 'Shirt', hsn: '6205', unit: 'pcs', qtyMilli: 1000, pricePaise: 1000_00, gstBps: 500, taxInclusive: false, ...o });
const bill = (o: object) => shop.call('POST', '/bills', { type: 'SALE', billDate: D, lines: [line()], ...o }).then((r) => { expect(r.status).toBe(201); return r.body; });
const send = async (path: string, file: Buffer | string, fields: Record<string, string> = {}, name = 'file.csv') => {
  const f = new FormData();
  f.append('file', new Blob([file as unknown as BlobPart]), name);
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  const r = await fetch(`${t.root}/khata/businesses/${shop.id}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${me.token}` }, body: f });
  return { status: r.status, body: await r.json() };
};

beforeAll(async () => {
  t = await start('accountant');
  me = await t.login('9822200001');
  shop = await me.shop({ name: 'Rao & Sons <Garments>', gstin: '29ABCDE1234F1Z5', stateCode: '29' });
  const add = async (key: string, d: object) => { id[key] = (await shop.call('POST', '/parties', { type: 'CUSTOMER', ...d })).body.id; };
  await add('b2b', { name: 'Kiran Traders', gstin: '29AAACK1234A1Z1', stateCode: '29', mobile: '9822200002' });
  await add('far', { name: 'Mumbai Mart', stateCode: '27' });
  await add('near', { name: 'Asha', mobile: '9822200003' });
  await add('twin', { name: 'Asha', mobile: '9822200004' });
  await add('sup', { type: 'SUPPLIER', name: 'Mill & Co', gstin: '29AAACM1234A1Z2', stateCode: '29' });
});
afterAll(() => t.app.close());

describe('GST return', () => {
  it('sorts the month into the tables of GSTR-1', async () => {
    await bill({ partyId: id.b2b, lines: [line({ qtyMilli: 2000 }), line({ name: 'Coat', hsn: '6203', gstBps: 1800, pricePaise: 3000_00 })] });
    await bill({ partyId: id.far, stateCode: '27', lines: [line({ qtyMilli: 100_000, pricePaise: 1500_00 })] });
    await bill({ partyId: id.far, stateCode: '27' });
    await bill({ partyId: id.near, lines: [line(), line({ name: 'Cloth bag', hsn: null, gstBps: 0, pricePaise: 50_00 })] });
    await bill({ type: 'SALE_RETURN', partyId: id.near, lines: [line({ qtyMilli: 500 })] });
    await bill({ type: 'SALE_RETURN', partyId: id.b2b });
    const gone = await bill({ partyId: id.near });
    await shop.call('POST', `/bills/${gone.id}/cancel`);
    await bill({ type: 'PURCHASE', partyId: id.sup, lines: [line({ qtyMilli: 10_000, pricePaise: 600_00 })] });

    const r = (await shop.call('GET', '/gst-return?month=2026-05')).body;
    const table = (n: string) => { const x = r.tables.find((s: { name: string }) => s.name === n); return { rows: x.rowCount, ...Object.fromEntries(x.totals) }; };
    expect(table('b2b,sez,de')).toMatchObject({ rows: 2, 'No. of Invoices': 1, 'Total Taxable Value': 5000, 'Total Invoice Value': 5640 });
    expect(table('b2cl')).toMatchObject({ rows: 1, 'Total Taxable Value': 150000 });
    expect(table('b2cs')).toMatchObject({ rows: 2, 'Total Taxable Value': 1500 });
    expect(table('cdnr')).toMatchObject({ rows: 1, 'Total Taxable Value': 1000 });
    expect(table('cdnur')).toMatchObject({ rows: 0 });
    expect(table('exemp')).toMatchObject({ 'Total Nil Rated Supplies': 50 });
    expect(table('docs')).toMatchObject({ 'Total Number': 7, 'Total Cancelled': 1 });
    // The HSN tables hold everything that was sold: the same total as all other tables together.
    expect(table('hsn(b2b)')['Total Taxable Value'] + table('hsn(b2c)')['Total Taxable Value']).toBe(5000 + 150000 + 1500 - 1000 + 50);
    expect(r.sales).toEqual({ taxablePaise: 155550_00, igstPaise: 7550_00, cgstPaise: 307_50, sgstPaise: 307_50 });
    expect(r.purchases).toMatchObject({ taxablePaise: 6000_00, cgstPaise: 150_00 });
    expect(r.checks.map((x: { title: string }) => x.title)).toEqual(expect.arrayContaining(['Items without an HSN code', 'Items sold at 0%', 'Not in this app']));

    const f = await shop.call('GET', '/gst-return/file?month=2026-05'), book = new Workbook();
    await book.xlsx.load(f.buf as never);
    expect(book.worksheets.map((w) => w.name)).toEqual(['b2b,sez,de', 'b2cl', 'b2cs', 'cdnr', 'cdnur', 'exemp', 'hsn(b2b)', 'hsn(b2c)', 'docs']);
    const w = book.getWorksheet('b2b,sez,de')!;
    expect(w.getRow(4).getCell(1).value).toBe('GSTIN/UIN of Recipient');
    expect([1, 2, 4, 5, 6, 11, 12].map((c) => w.getRow(5).getCell(c).value)).toEqual(['29AAACK1234A1Z1', 'Kiran Traders', '10-May-2026', 5640, '29-Karnataka', 5, 2000]);
  });
  it('is only for a shop with a GSTIN, and a real month', async () => {
    expect((await shop.call('GET', '/gst-return?month=2026-13')).status).toBe(400);
    const small = await me.shop({ name: 'No GST' });
    expect((await small.call('GET', '/gst-return?month=2026-05')).body.message).toContain('GSTIN');
  });
});

describe('Tally', () => {
  it('writes accounts and entries that balance to the paisa', async () => {
    await shop.call('POST', `/parties/${id.near}/entries`, { kind: 'GAVE', amountPaise: 99_00, entryDate: '2026-03-20' });
    await shop.call('POST', `/parties/${id.near}/entries`, { kind: 'GOT', amountPaise: 250_00, entryDate: D, mode: 'ONLINE' });
    await shop.call('POST', `/parties/${id.twin}/entries`, { kind: 'GAVE', amountPaise: 75_50, entryDate: D, note: 'Cloth & thread' });
    for (const [direction, category, mode] of [['OUT', 'Rent', 'CASH'], ['OUT', 'Bank deposit', 'CASH'], ['IN', 'Owner added money', 'CASH'], ['IN', 'Scrap', 'CASH']]) await shop.call('POST', '/cash', { direction, category, mode, amountPaise: 10_00, entryDate: D });
    const q = 'from=2026-04-01&to=2026-05-31', get = async (p: string) => { const r = await shop.call('GET', `/tally/${p}?${q}`); expect(r.status).toBe(200); expect(r.type).toContain('xml'); return r.buf.toString('utf8'); };
    const accounts = await get('accounts'), entries = await get('entries');
    const names = [...accounts.matchAll(/<LEDGER NAME="([^"]*)"/g)].map((x) => x[1]);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(names).toEqual(expect.arrayContaining(['Asha', 'Asha 2004'.replace('2004', '0004'), 'Mill &#38; Co', 'Rent', 'Scrap', 'Sales', 'CGST']));
    expect(accounts).toMatch(/NAME="Asha".*?<OPENINGBALANCE>-99\.00<\/OPENINGBALANCE>/);
    const list = [...entries.matchAll(/<VOUCHER [\s\S]*?<\/VOUCHER>/g)].map((x) => x[0]);
    const kinds = list.map((v) => /VCHTYPE="([^"]*)"/.exec(v)![1]);
    expect([...new Set(kinds)].sort()).toEqual(['Contra', 'Credit Note', 'Journal', 'Payment', 'Purchase', 'Receipt', 'Sales']);
    for (const v of list) {
      const rows = [...v.matchAll(/<ALLLEDGERENTRIES\.LIST><LEDGERNAME>(.*?)<\/LEDGERNAME><ISDEEMEDPOSITIVE>(Yes|No)<\/ISDEEMEDPOSITIVE>.*?<AMOUNT>(.*?)<\/AMOUNT>/g)];
      expect(rows.length).toBeGreaterThan(1);
      expect(rows.reduce((s, r) => s + Math.round(Number(r[3]) * 100), 0)).toBe(0);
      // A debit is "Yes" and has a minus. Every account named here is in the first file, or is Tally's own Cash.
      for (const r of rows) { expect(r[2] === 'Yes').toBe(Number(r[3]) < 0); expect([...names, 'Cash']).toContain(r[1]); }
    }
    expect(entries).toContain('<DATE>20260510</DATE>');
    expect((await shop.call('GET', '/tally?from=2024-01-01&to=2026-01-01')).status).toBe(400);
    expect((await shop.call('GET', '/tally')).body.to).toBe(todayIST());
  });
});

describe('bringing things in', () => {
  it('reads items from Excel, says what is wrong, and saves the rest once', async () => {
    const book = new Workbook(), ws = book.addWorksheet('Items');
    ws.addRow(['Rao & Sons stock report']); ws.addRow([]);
    ws.addRow(['Item name*', 'Item code', 'HSN', 'Sale price', 'Purchase price', 'Current stock quantity', 'Unit', 'Tax Rate', 'Barcode']);
    ws.addRow(['Towel', 'T1', 6302, 199.5, 120, 25, 'PCS', 'GST@5%', '8901234567890']);
    ws.addRow(['Towel', 'T2', 6302, 10, 5, 1, 'PCS', '', '']);
    ws.addRow(['Rope', '', '', '₹ 1,250.00', '', -3, 'm', '18%', '']);
    ws.addRow(['Bad', '', '', 'ask', '', '', '', '', '']);
    ws.addRow([{ richText: [{ text: 'Bed ' }, { text: 'sheet' }] }, '', '', { formula: '1+1', result: 2 }, '', '', '', '', '']);
    const file = Buffer.from(await book.xlsx.writeBuffer());
    const look = await send('/import/items', file, {}, 'items.xlsx');
    expect(look.status).toBe(200);
    expect(look.body.columns).toMatchObject({ name: 0, sku: 1, hsn: 2, salePrice: 3, purchasePrice: 4, stock: 5, unit: 6, gst: 7, barcode: 8 });
    expect(look.body).toMatchObject({ rowCount: 5, readyCount: 3, problemCount: 3, saved: null });
    expect(look.body.ready).toMatchObject([{ name: 'Towel', salePricePaise: 199_50, openingMilli: 25_000, gstBps: 500, unit: 'pcs', hsn: '6302' }, { name: 'Rope', salePricePaise: 1250_00, openingMilli: 0, gstBps: 1800 }, { name: 'Bed sheet', salePricePaise: 200 }]);
    expect(look.body.problems.map((p: { row: number }) => p.row)).toEqual([5, 6, 7]);
    const count = async () => (await shop.call('GET', '/items')).body;
    expect(JSON.stringify(await count())).not.toContain('Towel');
    expect((await send('/import/items', file, { save: 'true' }, 'items.xlsx')).body.saved).toBe(3);
    expect(JSON.stringify(await count())).toContain('"stockMilli":25000');
    expect((await send('/import/items', file, { save: 'true' }, 'items.xlsx')).body).toMatchObject({ saved: 0 });
    // The shopkeeper can point at another column.
    const mine = await send('/import/items', 'Thing;Cost\nLamp;40\n', { columns: JSON.stringify({ name: 0, salePrice: 1, evil: 0, unit: 99 }) });
    expect(mine.body.ready).toMatchObject([{ name: 'Lamp', salePricePaise: 40_00, purchasePricePaise: 0 }]);
    expect((await send('/import/items', 'a,b\n1,2\n')).body.need).toEqual(['name']);
    // Someone who may not add items cannot do it with a file either.
    await shop.call('POST', '/team', { mobile: '9822200009', name: 'Helper', role: 'STAFF' });
    const owner = me; me = await t.login('9822200009');
    for (const kind of ['items', 'bills']) expect((await send(`/import/${kind}`, 'name\nLamp\n', { save: 'true' })).status).toBe(403);
    me = owner;
  });
  it('keeps old bills apart from balances and stock', async () => {
    const before = (await shop.call('GET', `/parties/${id.b2b}`)).body.balancePaise;
    const csv = '\ufeffDate,Invoice No,Party Name,Item Name,Quantity,Unit Price,Total Amount,Balance Due\r\n31/12/2025,INV-1,kiran traders,"Shirt, blue",2,500,"1,000.00",400\r\n31/12/2025,INV-1,kiran traders,Belt,1,100,"1,000.00",400\r\n5-Jan-26,INV-2,Someone,Shoes,1,900,900,0\r\n45/99/2025,INV-3,X,,,,10,0\r\nTotal,,,,,,1900,\r\n';
    const look = (await send('/import/bills', csv)).body;
    expect(look).toMatchObject({ readyCount: 2, problemCount: 1 });
    expect(look.ready[0]).toMatchObject({ number: 'INV-1', billDate: '2025-12-31', partyId: id.b2b, totalPaise: 1000_00, paidPaise: 600_00, lines: [{ name: 'Shirt, blue', qtyMilli: 2000, pricePaise: 500_00 }, { name: 'Belt' }] });
    expect((await send('/import/bills', csv, { save: 'true' })).body.saved).toBe(2);
    expect((await send('/import/bills', csv, { save: 'true' })).body).toMatchObject({ saved: 0 });
    const list = (await shop.call('GET', `/old-bills?partyId=${id.b2b}`)).body;
    expect(list.rows).toHaveLength(1); expect(list.loads).toMatchObject([{ billCount: 2 }]);
    expect((await shop.call('GET', `/parties/${id.b2b}`)).body.balancePaise).toBe(before);
    expect((await shop.call('DELETE', `/old-bills/loads/${list.loads[0].id}`)).body.rows).toHaveLength(0);
  });
  it('refuses files that are broken, too big when opened, or old', async () => {
    const zip = (name: string, data: Buffer) => {
      const packed = deflateRawSync(data), n = Buffer.from(name), local = Buffer.alloc(30), head = Buffer.alloc(46), end = Buffer.alloc(22);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(n.length, 26);
      head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(8, 10); head.writeUInt32LE(packed.length, 20); head.writeUInt16LE(n.length, 28);
      end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + packed.length, 16);
      return Buffer.concat([local, n, packed, head, n, end]);
    };
    const row = '<row><c r="A1">';
    for (const f of [zip('xl/worksheets/sheet1.xml', Buffer.alloc(60 * 1024 * 1024, 65)), Buffer.from('PK\u0003\u0004 nothing'), Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), Buffer.from([0, 1, 2, 0])]) expect((await send('/import/items', f, {}, 'x.xlsx')).status).toBe(400);
    // A file made to be slow to read: a million rows that never end.
    const from = Date.now();
    expect((await send('/import/items', zip('xl/worksheets/sheet1.xml', Buffer.from(row.repeat(1_000_000))), {}, 'x.xlsx')).status).toBe(400);
    expect(Date.now() - from).toBeLessThan(8000);
  });
});
