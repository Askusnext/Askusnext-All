import { randomUUID } from 'crypto';
import { addDays, todayIST } from '../../src/khata/common/util';
import { financialYear, taxLine } from '../../src/khata/tax';
import { earned } from '../../src/khata/staff.service';
import { start } from './setup';

const day = todayIST();
let t: Awaited<ReturnType<typeof start>>;
let s: Awaited<ReturnType<Awaited<ReturnType<typeof t.login>>['shop']>>;
beforeAll(async () => {
  t = await start('billing');
  s = await (await t.login('9300000001')).shop({ name: 'श्री गणेश स्टोर्स', gstin: '33ABCDE1234F1Z5', upiId: 'shop@okbank' });
});
afterAll(() => t.app.close());

describe('GST maths', () => {
  const l = { qtyMilli: 1000, pricePaise: 11800, discountPaise: 0, taxInclusive: true, gstBps: 1800 };
  it('splits tax', () => {
    expect(taxLine(l, false)).toMatchObject({ taxablePaise: 10000, cgstPaise: 900, sgstPaise: 900, igstPaise: 0, totalPaise: 11800 });
    expect(taxLine({ ...l, taxInclusive: false, pricePaise: 10000 }, true)).toMatchObject({ igstPaise: 1800, totalPaise: 11800 });
    expect(taxLine({ ...l, taxInclusive: false, qtyMilli: 1500, pricePaise: 333, discountPaise: 50, gstBps: 500 }, false)).toMatchObject({ grossPaise: 500, taxablePaise: 450, cgstPaise: 11, sgstPaise: 11, totalPaise: 472 });
  });
  it('keeps inclusive prices exact for every amount and rate', () => {
    for (const gstBps of [500, 1200, 1800, 2800]) for (let pricePaise = 1; pricePaise < 2000; pricePaise += 7) expect(taxLine({ ...l, gstBps, pricePaise }, false).totalPaise).toBe(pricePaise);
  });
  it('knows the financial year', () => { expect([financialYear('2026-03-31'), financialYear('2026-04-01')]).toEqual(['25-26', '26-27']); });
});

describe('bills', () => {
  it('moves stock, khata and cash together and undoes them on cancel', async () => {
    const item = (await s.call('POST', '/items', { name: 'Rice', unit: 'kg', salePricePaise: 6000, purchasePricePaise: 4000, gstBps: 500, hsn: '1006', openingMilli: 10000, lowStockMilli: 9000 })).body;
    const cust = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'முருகன்' })).body;
    const sale = { type: 'SALE', partyId: cust.id, billDate: day, paidPaise: 5000, mode: 'CASH', lines: [{ itemId: item.id, name: 'Rice', hsn: '1006', unit: 'kg', qtyMilli: 2500, pricePaise: 6000, gstBps: 500 }] };
    const b = (await s.call('POST', '/bills', { ...sale, clientId: randomUUID() })).body;
    expect(b).toMatchObject({ taxablePaise: 15000, cgstPaise: 375, sgstPaise: 375, totalPaise: 15800, roundOffPaise: 50, paidPaise: 5000 });
    const bal = async () => (await s.call('GET', `/parties/${cust.id}`)).body.balancePaise;
    const stock = async () => (await s.call('GET', `/items/${item.id}`)).body.stockMilli;
    const cash = async () => (await s.call('GET', '/cash')).body.cashInHandPaise;
    expect([await bal(), await stock(), await cash()]).toEqual([10800, 7500, 5000]);

    const clientId = randomUUID();
    const pay = { clientId, amountPaise: 10800, mode: 'CASH', entryDate: day };
    const both = await Promise.all([s.call('POST', `/bills/${b.id}/payments`, pay), s.call('POST', `/bills/${b.id}/payments`, pay)]);
    expect(both.map((r) => r.body.paidPaise)).toEqual([15800, 15800]);
    expect((await s.call('POST', `/bills/${b.id}/payments`, { ...pay, clientId: randomUUID(), amountPaise: 1 })).status).toBe(400);
    expect([await bal(), await cash()]).toEqual([0, 15800]);

    const entry = (await s.call('GET', `/parties/${cust.id}/entries`)).body[0];
    expect((await s.call('DELETE', `/entries/${entry.id}`)).status).toBe(400);
    expect((await s.call('POST', `/bills/${b.id}/cancel`)).status).toBe(201);
    expect((await s.call('POST', `/bills/${b.id}/cancel`)).status).toBe(404);
    expect([await bal(), await stock(), await cash()]).toEqual([0, 10000, 0]);
    expect((await s.call('GET', `/bills/${b.id}/pdf`)).buf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('refuses bills that do not add up', async () => {
    const line = { name: 'X', unit: 'pcs', qtyMilli: 1000, pricePaise: 10000 };
    const bill = (o: object) => s.call('POST', '/bills', { type: 'SALE', billDate: day, lines: [line], paidPaise: 10000, mode: 'CASH', ...o });
    expect((await bill({})).status).toBe(201);
    expect((await bill({ paidPaise: 0 })).status).toBe(400);
    expect((await bill({ paidPaise: 99999 })).status).toBe(400);
    expect((await bill({ mode: undefined })).status).toBe(400);
    expect((await bill({ type: 'PURCHASE' })).status).toBe(400);
    expect((await bill({ lines: [] })).status).toBe(400);
    expect((await bill({ lines: [{ ...line, discountPaise: 10001 }] })).status).toBe(400);
    expect((await bill({ lines: [{ ...line, itemId: randomUUID() }] })).status).toBe(400);
  });

  it('numbers bills without gaps or repeats when many are saved at once', async () => {
    const x = await (await t.login('9300000002')).shop({ name: 'Busy' });
    const make = () => x.call('POST', '/bills', { type: 'SALE', billDate: '2026-05-01', paidPaise: 100, mode: 'CASH', lines: [{ name: 'Tea', unit: 'cup', qtyMilli: 1000, pricePaise: 100 }] });
    const numbers = (await Promise.all(Array.from({ length: 12 }, make))).map((r) => r.body.number).sort();
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => `INV/26-27/${String(i + 1).padStart(4, '0')}`));
  });

  it('charges IGST to another state, handles purchases and returns, and reports profit', async () => {
    const x = await (await t.login('9300000003')).shop({ name: 'Profit', stateCode: '33' });
    const sup = (await x.call('POST', '/parties', { type: 'SUPPLIER', name: 'Mill', stateCode: '29' })).body;
    const item = (await x.call('POST', '/items', { name: 'Oil', unit: 'l', salePricePaise: 20000, gstBps: 1800 })).body;
    const l = { itemId: item.id, name: 'Oil', unit: 'l', gstBps: 1800 };
    const pb = (await x.call('POST', '/bills', { type: 'PURCHASE', partyId: sup.id, billDate: day, lines: [{ ...l, qtyMilli: 10000, pricePaise: 10000 }] })).body;
    expect(pb).toMatchObject({ igstPaise: 18000, cgstPaise: 0, totalPaise: 118000 });
    expect((await x.call('GET', `/parties/${sup.id}`)).body.balancePaise).toBe(-118000);
    await x.call('POST', '/bills', { type: 'SALE', billDate: day, paidPaise: 94400, mode: 'ONLINE', lines: [{ ...l, qtyMilli: 4000, pricePaise: 20000 }] });
    await x.call('POST', '/bills', { type: 'SALE_RETURN', billDate: day, paidPaise: 23600, mode: 'ONLINE', lines: [{ ...l, qtyMilli: 1000, pricePaise: 20000 }] });
    await x.call('POST', '/bills', { type: 'ESTIMATE', billDate: day, lines: [{ ...l, qtyMilli: 5000, pricePaise: 20000 }] });
    await x.call('POST', '/cash', { direction: 'OUT', mode: 'CASH', amountPaise: 5000, entryDate: day, category: 'Rent' });
    await x.call('POST', '/cash', { direction: 'OUT', mode: 'CASH', amountPaise: 7000, entryDate: day, category: 'Owner withdrawal' });
    const ex = (await x.call('GET', '/cash?kind=expense')).body;
    expect([ex.rows.length, ex.cashOutPaise]).toEqual([1, 5000]);
    expect((await x.call('GET', `/items/${item.id}`)).body.stockMilli).toBe(7000);
    const pl = (await x.call('GET', '/reports/profit')).body;
    expect(pl.rows).toEqual([{ line: 'Sales before GST, after returns', amount: 60000 }, { line: 'Cost of items sold', amount: -30000 }, { line: 'Gross profit', amount: 30000 }, { line: 'Rent', amount: -5000 }, { line: 'Net profit', amount: 25000 }]);
    const gst = (await x.call('GET', '/reports/gst')).body;
    expect(gst.summary.map((v: { value: number }) => v.value)).toEqual([10800, 18000, -7200]);
    const dash = (await x.call('GET', '/dashboard')).body;
    expect(dash).toMatchObject({ salesTodayPaise: 70800, givePaise: 118000 });
    expect(dash.days).toHaveLength(14);
  });
});

describe('staff', () => {
  it('works out salary from attendance', () => {
    const marks = new Map([['2026-04-02', 'ABSENT'], ['2026-04-03', 'HALF'], ['2026-04-04', 'PRESENT']]);
    expect(earned({ salaryType: 'MONTHLY', salaryPaise: 3000000, joinedOn: '2026-04-01' }, marks, '2026-04-01', '2026-04-30')).toBe(2850000);
    expect(earned({ salaryType: 'DAILY', salaryPaise: 50000, joinedOn: '2026-04-01' }, marks, '2026-04-01', '2026-04-30')).toBe(75000);
  });
  it('posts salary to the cashbook and undoes it', async () => {
    const x = await (await t.login('9300000004')).shop({ name: 'Staffed' });
    const joinedOn = addDays(day, -1);
    const e = (await x.call('POST', '/staff', { name: 'Arun', salaryType: 'DAILY', salaryPaise: 60000, joinedOn })).body;
    await x.call('POST', '/staff/attendance', { dayDate: day, marks: [{ employeeId: e.id, status: 'ABSENT' }] });
    const list = (await x.call('POST', '/staff/attendance', { dayDate: day, marks: [{ employeeId: e.id, status: 'PRESENT' }] })).body;
    expect(list[0]).toMatchObject({ status: 'PRESENT', duePaise: 60000 });
    const paid = (await x.call('POST', `/staff/${e.id}/payments`, { kind: 'ADVANCE', amountPaise: 20000, mode: 'CASH', payDate: day })).body;
    expect(paid.duePaise).toBe(40000);
    expect((await x.call('GET', '/cash')).body.cashInHandPaise).toBe(-20000);
    expect((await x.call('DELETE', `/staff/payments/${paid.payments[0].id}`)).status).toBe(204);
    expect((await x.call('GET', '/cash')).body.cashInHandPaise).toBe(0);
  });
});

describe('files and downloads', () => {
  it('builds every report as data, PDF and Excel', async () => {
    const cust = (await s.call('GET', '/parties')).body.rows[0].id;
    const keys = (await s.call('GET', '/reports')).body.map((r: { key: string }) => r.key);
    await Promise.all(keys.map(async (k: string) => {
      const url = `/reports/${k}?from=2026-01-01&partyId=${cust}`;
      const [j, pdf, xlsx] = await Promise.all([s.call('GET', url), s.call('GET', `${url}&format=pdf`), s.call('GET', `${url}&format=xlsx`)]);
      expect([k, j.status]).toEqual([k, 200]);
      expect([k, pdf.buf.subarray(0, 4).toString(), xlsx.buf.subarray(0, 2).toString()]).toEqual([k, '%PDF', 'PK']);
    }));
    expect((await s.call('GET', `/statement/${cust}`)).type).toContain('pdf');
    expect((await s.call('GET', `/reports/profit?from=x'`)).status).toBe(400);
  });
  it('accepts real images only', async () => {
    const me = await t.login('9300000005');
    const shop = await me.shop({ name: 'Files' });
    const up = async (bytes: number[]) => {
      const f = new FormData();
      f.append('file', new Blob([Buffer.from(bytes)], { type: 'image/png' }), 'a.png');
      return fetch(`${(await t.app.getUrl()).replace('[::1]', 'localhost')}/api/khata/businesses/${shop.id}/files`, { method: 'POST', headers: { Authorization: `Bearer ${me.token}` }, body: f });
    };
    expect((await up([0x3c, 0x68, 0x74, 0x6d, 0x6c])).status).toBe(400);
    const ok = await up([0x89, 0x50, 0x4e, 0x47, 1, 2]);
    expect(ok.status).toBe(201);
    const got = await shop.call('GET', `/files/${((await ok.json()) as { id: string }).id}`);
    expect([got.type, got.buf.length]).toEqual(['image/png', 6]);
    expect((await s.call('GET', `/files/${randomUUID()}`)).status).toBe(404);
  });
});
