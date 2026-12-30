import { randomUUID } from 'crypto';
import { Workbook } from 'exceljs';
import { DataSource } from 'typeorm';
import { Db, shopScope } from '../../src/khata/common/db';
import { addDays, todayIST } from '../../src/khata/common/util';
import { start } from './setup';

const day = todayIST();
let t: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { t = await start('operations'); });
afterAll(() => t.app.close());
let n = 0;
const shop = async (d: object = {}) => (await t.login(`94000000${String(++n).padStart(2, '0')}`)).shop({ name: `Shop ${n}`, ...d });
type S = Awaited<ReturnType<typeof shop>>;
const item = async (s: S, d: object) => (await s.call('POST', '/items', { name: 'Rice', unit: 'kg', salePricePaise: 5000, purchasePricePaise: 4000, ...d })).body;
const sale = (itemId: string, qtyMilli: number, d: object = {}) => ({ type: 'SALE', billDate: day, paidPaise: (qtyMilli / 1000) * 5000, mode: 'CASH', lines: [{ itemId, name: 'Rice', unit: 'kg', qtyMilli, pricePaise: 5000 }], ...d });
const stock = async (s: S, id: string) => (await s.call('GET', `/items/${id}`)).body;

describe('stock', () => {
  it('never sells what is not there, even when two bills are saved at once', async () => {
    const s = await shop();
    const i = await item(s, { openingMilli: 1000 });
    const both = await Promise.all([s.call('POST', '/bills', sale(i.id, 1000)), s.call('POST', '/bills', sale(i.id, 1000))]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(both.find((r) => r.status === 400)!.body.message).toContain('Not enough Rice: 1 kg short');
    expect((await stock(s, i.id)).stockMilli).toBe(0);
    expect((await s.call('GET', '/cash')).body.cashInHandPaise).toBe(5000);
    // A refused bill must not use up a number.
    await s.call('PATCH', '', { allowNegativeStock: true });
    const b = (await s.call('POST', '/bills', sale(i.id, 2000))).body;
    expect(b.number).toMatch(/0002$/);
    expect((await stock(s, i.id)).stockMilli).toBe(-2000);
  });

  it('keeps places and batches apart, and sells the batch that expires first', async () => {
    const s = await shop();
    const i = await item(s, { name: 'Syrup', unit: 'pcs', trackBatches: true });
    const add = (batchNo: string, expiryDate: string, qtyMilli: number) => s.call('POST', `/items/${i.id}/stock`, { reason: 'IN', qtyMilli, moveDate: day, batchNo, expiryDate });
    await add('LATE', addDays(day, 400), 5000);
    await add('SOON', addDays(day, 20), 3000);
    const b = (await s.call('POST', '/bills', sale(i.id, 4000))).body;
    expect(b.lines[0].batchNo).toMatch(/^SOON exp .+, LATE exp/);
    const place = (await s.call('POST', '/locations', { name: 'Godown' })).body;
    expect((await s.call('POST', '/transfers', { toLocationId: place.id, moveDate: day, lines: [{ itemId: i.id, qtyMilli: 3000 }] })).status).toBe(201);
    const levels = (await stock(s, i.id)).levels;
    expect(levels.map((l: { locationName: string; batchNo: string; qtyMilli: number }) => [l.locationName, l.batchNo, l.qtyMilli])).toEqual([[null, 'LATE', 1000], ['Godown', 'LATE', 3000]]);
    // One is left in the shop. The three in the godown do not count.
    expect((await s.call('POST', '/bills', sale(i.id, 2000))).status).toBe(400);
    expect((await s.call('POST', '/bills', sale(i.id, 2000, { locationId: place.id }))).status).toBe(201);
    expect((await s.call('DELETE', `/locations/${place.id}`)).status).toBe(400);
    expect((await s.call('POST', '/transfers', { fromLocationId: place.id, toLocationId: place.id, moveDate: day, lines: [{ itemId: i.id, qtyMilli: 1 }] })).status).toBe(400);
    await s.call('POST', `/bills/${b.id}/cancel`);
    expect((await stock(s, i.id)).stockMilli).toBe(6000);
    expect((await s.call('GET', '/reports/expiry')).body.rows).toMatchObject([{ batchNo: 'SOON', qtyMilli: 3000 }]);
  });

  it('finds items by barcode, makes barcodes and labels, and applies price lists', async () => {
    const s = await shop();
    const a = await item(s, { barcode: '8901234567894' });
    const b = await item(s, { name: 'Dal' });
    expect((await s.call('POST', '/items', { name: 'Copy', barcode: '8901234567894' })).status).toBe(409);
    expect((await s.call('GET', '/items?q=8901234567894')).body.map((i: { id: string }) => i.id)).toEqual([a.id]);
    const made = (await s.call('POST', `/items/${b.id}/barcode`)).body.barcode;
    expect(made).toBe('2000000000015');
    expect((await s.call('POST', `/items/${b.id}/barcode`)).body.barcode).toBe(made);
    const labels = await s.call('POST', '/items/labels', { rows: [{ itemId: a.id, copies: 25 }, { itemId: b.id, copies: 2 }] });
    expect([labels.status, labels.buf.subarray(0, 4).toString()]).toEqual([200, '%PDF']);
    const list = (await s.call('POST', '/price-lists', { name: 'Hotels', items: [{ itemId: a.id, pricePaise: 4500 }] })).body;
    const p = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Mess', priceListId: list.id })).body;
    expect(p.priceListId).toBe(list.id);
    expect((await s.call('GET', `/price-lists/${list.id}`)).body.items).toEqual([{ itemId: a.id, pricePaise: 4500 }]);
    expect((await s.call('DELETE', `/price-lists/${list.id}`)).status).toBe(204);
    expect((await s.call('GET', `/parties/${p.id}`)).body.priceListId).toBeNull();
  });
});

describe('purchase orders', () => {
  it('receives goods in parts as purchase bills, and takes them back when one is cancelled', async () => {
    const s = await shop();
    const i = await item(s, { lowStockMilli: 5000, reorderMilli: 20000 });
    const sup = (await s.call('POST', '/parties', { type: 'SUPPLIER', name: 'Mill' })).body;
    expect((await s.call('GET', '/purchase-orders/reorder')).body[0]).toMatchObject({ id: i.id, suggestedMilli: 20000 });
    const po = (await s.call('POST', '/purchase-orders', { partyId: sup.id, orderDate: day, lines: [{ itemId: i.id, name: 'Rice', unit: 'kg', qtyMilli: 10000, pricePaise: 4000, gstBps: 500 }] })).body;
    expect(po).toMatchObject({ status: 'OPEN', totalPaise: 42000 });
    expect((await s.call('GET', '/purchase-orders/reorder')).body[0]).toMatchObject({ onOrderMilli: 10000, suggestedMilli: 10000 });
    const receive = (qtyMilli: number, clientId = randomUUID()) => s.call('POST', `/purchase-orders/${po.id}/receive`, { clientId, billDate: day, lines: [{ lineId: po.lines[0].id, qtyMilli, pricePaise: 4100 }] });
    const id = randomUUID();
    expect((await Promise.all([receive(4000, id), receive(4000, id)])).map((r) => r.body.lines[0].receivedMilli)).toEqual([4000, 4000]);
    expect((await receive(7000)).status).toBe(400);
    const done = (await receive(6000)).body;
    expect([done.status, done.bills.length]).toEqual(['RECEIVED', 2]);
    expect((await stock(s, i.id)).stockMilli).toBe(10000);
    expect((await s.call('GET', `/parties/${sup.id}`)).body.balancePaise).toBe(-43000);
    expect((await s.call('POST', `/bills/${done.bills[1].id}/cancel`)).status).toBe(201);
    expect((await s.call('GET', `/purchase-orders/${po.id}`)).body).toMatchObject({ status: 'PART', lines: [{ receivedMilli: 4000 }] });
    expect((await s.call('GET', `/purchase-orders/${po.id}/pdf`)).buf.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('bills', () => {
  it('edits a bill without leaving anything behind, and keeps the old version', async () => {
    const s = await shop();
    const i = await item(s, { openingMilli: 10000 });
    const [a, b] = await Promise.all(['Asha', 'Bala'].map(async (name) => (await s.call('POST', '/parties', { type: 'CUSTOMER', name })).body));
    const bill = (await s.call('POST', '/bills', sale(i.id, 2000, { partyId: a.id, paidPaise: 3000 }))).body;
    const bal = async (id: string) => (await s.call('GET', `/parties/${id}`)).body.balancePaise;
    expect([await bal(a.id), (await stock(s, i.id)).stockMilli]).toEqual([7000, 8000]);
    // The customer and quantity were both wrong.
    const edited = await s.call('PUT', `/bills/${bill.id}`, sale(i.id, 5000, { partyId: b.id }));
    expect(edited.body).toMatchObject({ number: bill.number, totalPaise: 25000, paidPaise: 3000 });
    expect([await bal(a.id), await bal(b.id), (await stock(s, i.id)).stockMilli]).toEqual([0, 22000, 5000]);
    expect((await s.call('GET', '/cash')).body.cashInHandPaise).toBe(3000);
    expect((await s.call('GET', `/bills/${bill.id}/revisions`)).body[0].snapshot).toMatchObject({ totalPaise: 10000, partyName: 'Asha', lines: [{ qtyMilli: 2000 }] });
    for (const bad of [sale(i.id, 500, { partyId: b.id }), sale(i.id, 5000), sale(i.id, 11000, { partyId: b.id }), sale(i.id, 5000, { partyId: b.id, billDate: '2025-05-01' }), { ...sale(i.id, 5000, { partyId: b.id }), type: 'ESTIMATE' }]) {
      expect((await s.call('PUT', `/bills/${bill.id}`, bad)).status).toBe(400);
    }
    expect([await bal(b.id), (await stock(s, i.id)).stockMilli]).toEqual([22000, 5000]);
    await s.call('POST', `/bills/${bill.id}/cancel`);
    expect([await bal(b.id), (await stock(s, i.id)).stockMilli]).toEqual([0, 10000]);
  });
  it('keeps drafts until the bill is saved', async () => {
    const s = await shop();
    const i = await item(s, { openingMilli: 10000 });
    const d = (await s.call('POST', '/drafts', { type: 'SALE', title: 'Asha', totalPaise: 5000, data: { rows: [{ name: 'half ty' }] } })).body;
    await s.call('PUT', `/drafts/${d.id}`, { type: 'SALE', title: 'Asha', totalPaise: 5000, data: { rows: [{ name: 'half typed' }] } });
    expect((await s.call('GET', `/drafts/${d.id}`)).body.data).toEqual({ rows: [{ name: 'half typed' }] });
    expect((await stock(s, i.id)).stockMilli).toBe(10000);
    await s.call('POST', '/bills', sale(i.id, 1000, { draftId: d.id }));
    expect((await s.call('GET', '/drafts')).body).toEqual([]);
  });
});

describe('money', () => {
  it('closes a day, points out later changes, and opens it again', async () => {
    const s = await shop();
    const cash = (d: object) => s.call('POST', '/cash', { direction: 'IN', mode: 'CASH', amountPaise: 10000, entryDate: day, ...d });
    await cash({ entryDate: addDays(day, -1) });
    const e = (await cash({ direction: 'OUT', amountPaise: 2500, category: 'Rent' })).body;
    await cash({ mode: 'ONLINE' });
    expect((await s.call('GET', `/closings/${day}`)).body).toMatchObject({ openingPaise: 10000, cashOutPaise: 2500, onlineInPaise: 10000, expectedPaise: 7500, closed: null });
    const closed = (await s.call('POST', '/closings', { dayDate: day, countedPaise: 7000, adjust: true })).body;
    expect(closed).toMatchObject({ expectedPaise: 7000, closed: { expectedPaise: 7500, countedPaise: 7000, changedPaise: 0 } });
    expect((await s.call('POST', '/closings', { dayDate: day, countedPaise: 7000 })).status).toBe(409);
    expect((await s.call('POST', '/closings', { dayDate: addDays(day, 1), countedPaise: 0 })).status).toBe(400);
    const changed = (await s.call('PATCH', `/cash/${e.id}`, { direction: 'OUT', mode: 'CASH', amountPaise: 3000, entryDate: day, category: 'Rent' })).body;
    expect(changed.replacesId).toBe(e.id);
    expect((await s.call('GET', `/closings/${day}`)).body.closed.changedPaise).toBe(-500);
    expect((await s.call('DELETE', `/closings/${day}`)).body).toMatchObject({ expectedPaise: 7000, closed: null });
    expect((await s.call('GET', '/reports/closings')).status).toBe(200);
  });
  it('prints a salary slip that adds up', async () => {
    const s = await shop();
    const e = (await s.call('POST', '/staff', { name: 'Arun', salaryType: 'DAILY', salaryPaise: 50000, joinedOn: day })).body;
    await s.call('POST', '/staff/attendance', { dayDate: day, marks: [{ employeeId: e.id, status: 'PRESENT' }] });
    await s.call('POST', `/staff/${e.id}/payments`, { kind: 'SALARY', amountPaise: 20000, payDate: day });
    const { StaffService } = await import('../../src/khata/staff.service');
    const slip = await t.app.get(StaffService).slip({ bid: s.id } as never, e.id, day.slice(0, 7));
    expect(slip).toMatchObject({ broughtPaise: 0, earnedPaise: 50000, paidPaise: 20000, duePaise: 30000 });
    expect((await s.call('GET', `/staff/${e.id}/slip?month=${day.slice(0, 7)}`)).buf.subarray(0, 4).toString()).toBe('%PDF');
    expect((await s.call('GET', `/staff/${e.id}/slip?month=x`)).status).toBe(400);
  });
});

describe('khata', () => {
  it('pages, searches and tags a long list, and shows what an entry was before', async () => {
    const s = await shop();
    await s.call('POST', '/parties/import', { rows: Array.from({ length: 60 }, (_, i) => ({ type: 'CUSTOMER', name: `Person ${String(i).padStart(2, '0')}`, openingPaise: 100 * (i + 1), tags: i < 3 ? ['Hotel'] : [] })) });
    const page = (await s.call('GET', '/parties?sort=highest&limit=20&offset=20')).body;
    expect([page.count, page.rows.length, page.rows[0].name, page.getPaise]).toEqual([60, 20, 'Person 39', 183000]);
    expect((await s.call('GET', '/parties?tag=Hotel')).body.count).toBe(3);
    expect((await s.call('GET', `/parties?q=${encodeURIComponent('100%')}`)).body.count).toBe(0);
    const p = page.rows[0];
    const e = (await s.call('POST', `/parties/${p.id}/entries`, { kind: 'GAVE', amountPaise: 700, entryDate: day })).body;
    const x = (await s.call('PATCH', `/entries/${e.id}`, { kind: 'GAVE', amountPaise: 900, entryDate: day })).body;
    expect((await s.call('GET', `/entries/${x.id}/history`)).body.map((h: { amountPaise: number }) => h.amountPaise)).toEqual([900, 700]);
  });
  it('honours the last day and PIN of a statement link', async () => {
    const s = await shop();
    const p = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Meena', openingPaise: 100 })).body;
    const url = `/public/statement/${p.shareToken}`;
    const ruled = (await s.call('PATCH', `/parties/${p.id}/link`, { pin: '4821', expiresOn: day })).body;
    expect(ruled).toMatchObject({ shareHasPin: true, shareExpiresOn: day });
    expect(JSON.stringify(ruled)).not.toContain('PinHash');
    expect((await t.http('GET', url)).status).toBe(403);
    expect((await t.http('POST', url, { pin: '4821' })).body.balancePaise).toBe(100);
    expect((await t.http('POST', `${url}/pdf`, { pin: '4821' })).buf.subarray(0, 4).toString()).toBe('%PDF');
    for (let i = 0; i < 10; i++) expect((await t.http('POST', url, { pin: '0000' })).status).toBe(403);
    expect((await t.http('POST', url, { pin: '4821' })).body.message).toContain('Too many');
    await t.app.get(DataSource).query(`UPDATE khata.parties SET share_pin_hash=NULL, share_expires_on=$2 WHERE id=$1`, [p.id, addDays(day, -1)]);
    expect((await t.http('GET', url)).status).toBe(404);
  });
});

describe('safety', () => {
  it('lists devices and signs one out at once', async () => {
    const a = await t.login('9400000090'), b = await t.login('9400000090');
    const s = await a.shop({ name: 'Two phones' });
    const list = (await a.call('GET', '/auth/sessions')).body;
    expect(list.map((d: { current: boolean }) => d.current)).toEqual([true, false]);
    expect((await b.call('GET', `/businesses/${s.id}/parties`)).status).toBe(200);
    await a.call('DELETE', `/auth/sessions/${list[1].id}`);
    expect((await b.call('GET', `/businesses/${s.id}/parties`)).status).toBe(401);
    expect((await t.http('POST', '/auth/refresh', { refreshToken: b.refreshToken })).status).toBe(401);
    expect((await a.call('GET', `/businesses/${s.id}/parties`)).status).toBe(200);
  });

  it('hides other shops inside the database itself', async () => {
    const [a, b] = [await shop(), await shop()];
    const p = (await a.call('POST', '/parties', { type: 'CUSTOMER', name: 'Secret' })).body;
    const db = t.app.get(Db);
    // These queries forget to ask for the right shop on purpose.
    await shopScope.run(b.id, async () => {
      expect(await db.q(`SELECT * FROM khata.parties`)).toEqual([]);
      expect(await db.q(`UPDATE khata.parties SET name='x' WHERE id=$1 RETURNING id`, [p.id])).toEqual([]);
      await expect(db.insert('khata.parties', { businessId: a.id, type: 'CUSTOMER', name: 'Planted' })).rejects.toThrow(/row-level security/);
      await expect(db.q(`SELECT * FROM identity.sessions`)).rejects.toThrow(/permission denied/);
      await expect(db.q(`UPDATE khata.subscriptions SET plan_code='PRO'`)).rejects.toThrow(/permission denied/);
    });
    const open = await db.q(`SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='khata' AND relkind='r' AND NOT relrowsecurity`);
    expect(open.map((r) => r.relname)).toEqual(['plans']);
  });

  it('gives a custom role exactly what the owner ticked', async () => {
    const s = await shop();
    const role = (await s.call('POST', '/roles', { name: 'Store keeper', permissions: ['items', 'orders'] })).body.roles[0];
    await s.call('POST', '/team', { mobile: '9400000091', name: 'Kala', role: 'STAFF', roleId: role.id });
    const u = await t.login('9400000091');
    expect((await u.call('GET', '/businesses')).body[0]).toMatchObject({ roleName: 'Store keeper', permissions: ['items', 'orders'] });
    const as = async (m: string, p: string, b?: object) => (await u.call(m, `/businesses/${s.id}${p}`, b)).status;
    expect(await as('POST', '/items', { name: 'New' })).toBe(201);
    expect(await as('GET', '/purchase-orders')).toBe(200);
    for (const [m, p] of [['GET', '/dashboard'], ['GET', '/cash'], ['GET', '/staff'], ['GET', '/insights'], ['POST', '/roles'], ['GET', '/team']]) expect(await as(m, p)).toBe(403);
    expect((await s.call('DELETE', `/roles/${role.id}`)).status).toBe(400);
  });
});

describe('download everything', () => {
  it('makes one workbook with every record', async () => {
    const s = await shop();
    const i = await item(s, { openingMilli: 10000 });
    await s.call('POST', '/bills', sale(i.id, 1000));
    const { JobsService } = await import('../../src/khata/jobs.service');
    const e = (await s.call('POST', '/exports', { report: 'everything', format: 'xlsx' })).body;
    await t.app.get(JobsService).drain();
    const list = (await s.call('GET', '/exports')).body;
    expect(list[0]).toMatchObject({ id: e.id, status: 'READY' });
    const wb = new Workbook();
    await wb.xlsx.load((await s.call('GET', `/exports/${e.id}/file`)).buf as never);
    expect(wb.worksheets.map((w) => w.name)).toContain('Khata entries');
    const bills = wb.getWorksheet('Bills')!, column = (bills.getRow(1).values as string[]).indexOf('Total');
    expect(bills.getRow(2).getCell(column).value).toBe(50);
    expect((await s.call('GET', '/notifications')).body).toMatchObject({ unread: 1, rows: [{ kind: 'EXPORT' }] });
    await s.call('POST', '/notifications/seen');
    expect((await s.call('GET', '/notifications')).body.unread).toBe(0);
  });
});
