import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { addDays, monthDay, todayIST } from '../../src/khata/common/util';
import { JobsService } from '../../src/khata/jobs.service';
import { start } from './setup';

const day = todayIST();
let t: Awaited<ReturnType<typeof start>>, n = 0;
beforeAll(async () => { t = await start('everyday'); });
afterAll(() => t.app.close());
const shop = async (d: object = {}) => (await t.login(`94000000${String(++n).padStart(2, '0')}`)).shop({ name: `Shop ${n}`, ...d });
type Shop = Awaited<ReturnType<typeof shop>>;
const jobs = () => t.app.get(JobsService);
const sql = (q: string, a: unknown[] = []) => t.app.get(DataSource).query(q, a);
const at = (d: string, hour: number) => new Date(`${d}T${String(hour).padStart(2, '0')}:05:00+05:30`);
const ok = async (r: ReturnType<Shop['call']>) => { const x = await r; if (x.status >= 300) throw new Error(`${x.status} ${JSON.stringify(x.body)}`); return x.body; };
const party = (s: Shop, type: string, name: string, d: object = {}) => ok(s.call('POST', '/parties', { type, name, ...d }));
const item = (s: Shop, name: string, d: object = {}) => ok(s.call('POST', '/items', { name, unit: 'pcs', salePricePaise: 10000, purchasePricePaise: 6000, openingMilli: 100_000, ...d }));
const line = (i: { id: string; name: string }, qty: number, price: number) => ({ itemId: i.id, name: i.name, unit: 'pcs', qtyMilli: qty * 1000, pricePaise: price, gstBps: 0, taxInclusive: false, discountPaise: 0 });
const bill = (s: Shop, type: string, partyId: string | null, lines: object[], d: object = {}) => ok(s.call('POST', '/bills', { type, partyId, partyName: partyId ? undefined : 'Cash', billDate: day, lines, paidPaise: 0, ...d }));
const news = (s: Shop, kind: string) => sql(`SELECT title, body, link FROM khata.notifications WHERE business_id=$1 AND kind=$2 ORDER BY id`, [s.id, kind]);

describe('expenses that repeat', () => {
  it('keeps the day of the month, also after short months', () => {
    expect([1, 2, 3].map((m) => monthDay('2026-01-31', m, 31))).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
    expect(monthDay('2026-02-28', 1, 31)).toBe('2026-03-31');
    expect(monthDay('2026-03-01', -1)).toBe('2026-02-01');
  });
  it('adds one that waits only once, however often it is tapped, and can skip a month', async () => {
    const s = await shop();
    let r = (await ok(s.call('POST', '/upcoming/repeats', { category: 'Rent', amountPaise: 1500000, mode: 'ONLINE', nextOn: day, auto: false }))).repeats[0];
    const all = await Promise.all([1, 2, 3].map(() => s.call('POST', `/upcoming/repeats/${r.id}/add`, { dueOn: day, amountPaise: 1550000 })));
    expect(all.map((x) => x.status)).toEqual([200, 200, 200]);
    const cash = await sql(`SELECT category, amount_paise, mode FROM khata.cash_entries WHERE business_id=$1`, [s.id]);
    expect(cash).toEqual([{ category: 'Rent', amount_paise: '1550000', mode: 'ONLINE' }]);
    r = (await ok(s.call('GET', '/upcoming'))).repeats[0];
    expect([r.nextOn, r.amountPaise]).toEqual([monthDay(day, 1), 1500000]);
    await ok(s.call('POST', `/upcoming/repeats/${r.id}/skip`, { dueOn: r.nextOn }));
    expect((await ok(s.call('GET', '/upcoming'))).repeats[0].nextOn).toBe(monthDay(day, 2));
    expect((await s.call('PUT', `/upcoming/repeats/${r.id}`, { category: 'Rent', amountPaise: 1, mode: 'CASH', nextOn: addDays(day, -1), auto: true })).status).toBe(400);
    await ok(s.call('DELETE', `/upcoming/repeats/${r.id}`));
    expect((await s.call('POST', `/upcoming/repeats/${r.id}/add`, { dueOn: monthDay(day, 2) })).status).toBe(404);
  });
  it('adds automatic ones by itself, each on its own date', async () => {
    const s = await shop();
    const r = (await ok(s.call('POST', '/upcoming/repeats', { category: 'Internet', amountPaise: 99900, mode: 'ONLINE', nextOn: day, auto: true }))).repeats[0];
    // The server was off for two months.
    await sql(`UPDATE khata.repeats SET next_on=$2 WHERE id=$1`, [r.id, monthDay(day, -2)]);
    await Promise.all([jobs().schedule(at(day, 7)), jobs().schedule(at(day, 8))]);
    await jobs().drain();
    const got = (await sql(`SELECT to_char(entry_date,'YYYY-MM-DD') AS d, source FROM khata.cash_entries WHERE business_id=$1 ORDER BY 1`, [s.id]));
    expect(got).toEqual([-2, -1, 0].map((m) => ({ d: monthDay(monthDay(day, -2), m + 2, Number(day.slice(8))), source: 'MANUAL' })));
    expect(await news(s, 'PAY')).toHaveLength(3);
  });
});

describe('planned payments to suppliers', () => {
  it('splits a bill into payments, records each on the bill, and opens one again when its entry is deleted', async () => {
    const s = await shop(), sup = await party(s, 'SUPPLIER', 'Anand Traders'), i = await item(s, 'Rice');
    const b = await bill(s, 'PURCHASE', sup.id, [line(i, 10, 10000)]);
    const parts = [{ dueOn: day, amountPaise: 40000 }, { dueOn: addDays(day, 30), amountPaise: 60000 }], clientId = randomUUID();
    await ok(s.call('POST', '/upcoming/payments', { clientId, partyId: sup.id, billId: b.id, parts }));
    let u = await ok(s.call('POST', '/upcoming/payments', { clientId, partyId: sup.id, billId: b.id, parts }));
    expect(u.planned.map((p: { amountPaise: number }) => p.amountPaise)).toEqual([40000, 60000]);
    expect((await s.call('POST', '/upcoming/payments', { partyId: sup.id, billId: b.id, parts: [{ dueOn: day, amountPaise: 1 }] })).body.message).toContain('already planned');
    expect((await s.call('PUT', `/upcoming/payments/${u.planned[0].id}`, { dueOn: day, amountPaise: 40001 })).status).toBe(400);
    await jobs().schedule(at(day, 9));
    await jobs().drain();
    expect((await news(s, 'PAY'))[0]).toEqual({ title: 'To pay today: ₹400', body: 'Anand Traders ₹400', link: '/app/upcoming' });
    const pay = () => s.call('POST', `/upcoming/payments/${u.planned[0].id}/pay`, { amountPaise: 40000, mode: 'CASH', entryDate: day });
    expect((await Promise.all([pay(), pay()])).map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await ok(s.call('GET', `/bills/${b.id}`))).paidPaise).toBe(40000);
    expect((await ok(s.call('GET', `/parties/${sup.id}`))).balancePaise).toBe(-60000);
    // Paid in full another way: nothing is left to plan.
    await ok(s.call('POST', `/bills/${b.id}/payments`, { amountPaise: 60000, mode: 'CASH', entryDate: day }));
    u = await ok(s.call('GET', '/upcoming'));
    expect([u.planned.length, u.paid.length]).toEqual([0, 1]);
  });
  it('without a bill it goes to the khata, and deleting that entry brings the plan back', async () => {
    const s = await shop(), sup = await party(s, 'SUPPLIER', 'Babu', { openingPaise: -500000 }), cust = await party(s, 'CUSTOMER', 'Meena');
    expect((await s.call('POST', '/upcoming/payments', { partyId: cust.id, parts: [{ dueOn: day, amountPaise: 100 }] })).status).toBe(400);
    const p = (await ok(s.call('POST', '/upcoming/payments', { partyId: sup.id, note: 'Second half', parts: [{ dueOn: day, amountPaise: 200000 }] }))).planned[0];
    await ok(s.call('POST', `/upcoming/payments/${p.id}/pay`, { amountPaise: 150000, mode: 'ONLINE', entryDate: day }));
    const e = (await ok(s.call('GET', `/parties/${sup.id}/entries`)))[0];
    expect([e.amountPaise, e.note, e.balancePaise]).toEqual([150000, 'Second half', -350000]);
    const moved = await ok(s.call('PATCH', `/entries/${e.id}`, { kind: 'GAVE', amountPaise: 160000, mode: 'CASH', entryDate: day }));
    expect((await ok(s.call('GET', '/upcoming'))).paid).toHaveLength(1);
    await s.call('DELETE', `/entries/${moved.id}`);
    expect((await ok(s.call('GET', '/upcoming'))).planned).toHaveLength(1);
    await ok(s.call('DELETE', `/upcoming/payments/${p.id}`));
    expect((await s.call('POST', `/upcoming/payments/${p.id}/pay`, { amountPaise: 1, mode: 'CASH', entryDate: day })).status).toBe(404);
  });
  it('stops with a cancelled bill', async () => {
    const s = await shop(), sup = await party(s, 'SUPPLIER', 'Anand'), i = await item(s, 'Rice');
    const b = await bill(s, 'PURCHASE', sup.id, [line(i, 1, 10000)]);
    await ok(s.call('POST', '/upcoming/payments', { partyId: sup.id, billId: b.id, parts: [{ dueOn: day, amountPaise: 10000 }] }));
    await ok(s.call('POST', `/bills/${b.id}/cancel`));
    expect((await ok(s.call('GET', '/upcoming'))).planned).toHaveLength(0);
  });
});

describe('weekly and monthly news', () => {
  it('comes once, with the right period, and can be switched off', async () => {
    const s = await shop(), quiet = await shop({ weeklySummary: false, monthlyReport: false });
    const monday = '2027-02-01', i = await item(s, 'Tea'), c = await party(s, 'CUSTOMER', 'Meena');
    await bill(s, 'SALE', c.id, [line(i, 3, 10000)], { billDate: '2027-01-29' });
    await bill(s, 'SALE', c.id, [line(i, 2, 10000)], { billDate: '2027-01-20' });
    await sql(`UPDATE khata.activity SET created_at='2027-01-28 10:00+05:30' WHERE business_id=ANY($1)`, [[s.id, quiet.id]]);
    for (const h of [8, 9, 10]) await jobs().schedule(at(monday, h));
    await jobs().schedule(at('2027-02-02', 9));
    await jobs().drain();
    const got = await news(s, 'SUMMARY');
    expect(got.map((x: { title: string }) => x.title).sort()).toEqual(['Last week: sales ₹300', 'Your January report is ready']);
    const week = got.find((x: { title: string }) => x.title.startsWith('Last'));
    expect(week.body).toContain('50% more than the week before.');
    expect(week.body).toContain('Best seller: Tea.');
    expect(week.link).toBe('/app/insights?from=2027-01-25&to=2027-01-31');
    expect(got.find((x: { title: string }) => x.title.startsWith('Your')).body).toBe('Sales ₹500, expenses ₹0, net profit ₹200.');
    expect(await news(quiet, 'SUMMARY')).toHaveLength(0);
  });
  it('the monthly report agrees with the profit and loss, and stands beside the month before', async () => {
    const s = await shop(), i = await item(s, 'Tea'), c = await party(s, 'CUSTOMER', 'Meena');
    await bill(s, 'SALE', c.id, [line(i, 3, 10000)], { billDate: '2026-03-31' });
    await bill(s, 'SALE', c.id, [line(i, 1, 10000)], { billDate: '2026-02-28' });
    await ok(s.call('POST', '/cash', { direction: 'OUT', mode: 'CASH', amountPaise: 5000, entryDate: '2026-03-10', category: 'Rent' }));
    const r = await ok(s.call('GET', '/reports/month?from=2026-03-01&to=2026-03-31'));
    const row = (l: string) => { const x = r.rows.find((y: { line: string }) => y.line.startsWith(l)); return [x.now, x.before, x.diff]; };
    expect(row('Sales')).toEqual([30000, 10000, 20000]);
    expect(row('Expenses')).toEqual([5000, 0, 5000]);
    expect(row('Net profit')).toEqual([30000 - 18000 - 5000, 4000, 3000]);
    expect(row("You'll get")).toEqual([40000, 10000, 30000]);
    const pl = await ok(s.call('GET', '/reports/profit?from=2026-03-01&to=2026-03-31'));
    expect(JSON.stringify(pl.rows)).toContain('7000');
    expect((await s.call('GET', '/reports/month?from=2026-03-01&to=2026-03-31&format=pdf')).buf.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('bill designs and labels', () => {
  it('draws every design, on the right paper, and refuses other values', async () => {
    const s = await shop({ upiId: 'shop@okbank', gstin: '33AAAAA0000A1Z5', stateCode: '33' }), i = await item(s, 'Rice'), c = await party(s, 'CUSTOMER', 'மீனா');
    const b = await bill(s, 'SALE', c.id, [{ ...line(i, 2, 10000), gstBps: 500 }], { notes: 'Thank you' });
    const size = (buf: Buffer) => /MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(buf.toString('latin1'))!.slice(1).map(Number);
    for (const billDesign of ['CLASSIC', 'BAND', 'BOXED', 'ROLL']) {
      await ok(s.call('PATCH', '', { billDesign, billColor: '#7a1f3d', billSignature: true }));
      const pdf = await s.call('GET', `/bills/${b.id}/pdf`), sample = await s.call('GET', `/bill-sample?design=${billDesign}&color=%23ffffff`);
      expect([pdf.type, sample.type]).toEqual(['application/pdf', 'application/pdf']);
      const [w, h] = size(pdf.buf);
      if (billDesign === 'ROLL') { expect(w).toBeCloseTo((80 * 72) / 25.4); expect(h).toBeGreaterThan(250); expect(h).toBeLessThan(700); } else expect(Math.round(w)).toBe(595);
    }
    expect((await s.call('PATCH', '', { billDesign: 'FANCY' })).status).toBe(400);
    expect((await s.call('PATCH', '', { billColor: 'red' })).status).toBe(400);
    expect((await s.call('GET', '/bill-sample?color=javascript')).status).toBe(400);
  });
  it('makes labels with bars or QR codes', async () => {
    const s = await shop(), i = await item(s, 'Rice');
    await ok(s.call('POST', `/items/${i.id}/barcode`));
    const files = await Promise.all([undefined, 'BAR', 'QR'].map((code) => s.call('POST', '/items/labels', { code, rows: [{ itemId: i.id, copies: 30 }] })));
    expect(files.map((f) => f.type)).toEqual(Array(3).fill('application/pdf'));
    expect(files[2].buf.length).not.toBe(files[1].buf.length);
    expect((await s.call('POST', '/items/labels', { code: 'X', rows: [{ itemId: i.id, copies: 1 }] })).status).toBe(400);
  });
});

describe('supplier prices', () => {
  it('compares the last price of each supplier for the same item', async () => {
    const s = await shop(), i = await item(s, 'Rice'), a = await party(s, 'SUPPLIER', 'Anand'), b = await party(s, 'SUPPLIER', 'Babu');
    await bill(s, 'PURCHASE', a.id, [line(i, 10, 5000)], { billDate: addDays(day, -20) });
    await bill(s, 'PURCHASE', a.id, [line(i, 10, 7000)], { billDate: addDays(day, -2) });
    await bill(s, 'PURCHASE', b.id, [{ ...line(i, 5, 7000), discountPaise: 2500 }], { billDate: addDays(day, -9) });
    const x = await bill(s, 'PURCHASE', b.id, [line(i, 5, 100)], { billDate: day });
    await ok(s.call('POST', `/bills/${x.id}/cancel`));
    const rows = await ok(s.call('GET', `/items/${i.id}/suppliers`));
    expect(rows.map((r: Record<string, unknown>) => [r.partyName, r.lastPaise, r.lowestPaise, r.boughtCount])).toEqual([['Babu', 6500, 6500, 1], ['Anand', 7000, 5000, 2]]);
    const rep = await ok(s.call('GET', `/reports/supplier-prices?from=${addDays(day, -30)}&to=${day}`));
    expect(rep.rows.map((r: { note: string }) => r.note)).toEqual(['Cheapest', '']);
  });
});

describe('shifts', () => {
  it('plans a week, clocks people in and out, and counts hours and late starts', async () => {
    const s = await shop(), e = await ok(s.call('POST', '/staff', { name: 'Kavin', salaryType: 'MONTHLY', salaryPaise: 1500000, joinedOn: addDays(day, -60) }));
    const shifts = await ok(s.call('POST', '/shifts', { name: 'Morning', startsAt: '09:00', endsAt: '17:00' }));
    expect((await s.call('POST', '/shifts', { name: 'morning', startsAt: '08:00', endsAt: '17:00' })).status).toBe(409);
    const night = (await ok(s.call('POST', '/shifts', { name: 'Night', startsAt: '21:00', endsAt: '06:00' }))).find((x: { name: string }) => x.name === 'Night');
    const from = addDays(day, -6), cell = (d: number, shiftId: string | null) => ({ employeeId: e.id, dayDate: addDays(day, d), shiftId });
    await ok(s.call('PUT', `/shifts/week?from=${from}`, { cells: [cell(-6, shifts[0].id), cell(-5, shifts[0].id), cell(-4, night.id), cell(-3, null)] }));
    const times = (d: number, i: string | null, o: string | null) => ok(s.call('PUT', `/shifts/times?from=${from}`, { employeeId: e.id, dayDate: addDays(day, d), in: i, out: o }));
    await times(-6, '09:05', '17:05'); await times(-5, '09:30', '17:00');
    const w = await times(-4, '20:55', '06:10');
    expect(w.people[0].days.map((d: { late: boolean; shiftName: string }) => [d.shiftName, d.late])).toEqual([['Morning', false], ['Morning', true], ['Night', false], [null, false]]);
    expect((await s.call('PUT', '/shifts/times', { employeeId: e.id, dayDate: addDays(day, 1), in: '09:00' })).status).toBe(400);
    expect((await s.call('PUT', '/shifts/times', { employeeId: e.id, dayDate: day, out: '00:01' })).status).toBe(400);
    expect((await s.call('POST', '/shifts/clock', { employeeId: e.id, what: 'OUT' })).body.message).toBe('Kavin has not come in today');
    expect((await Promise.all([1, 2].map(() => s.call('POST', '/shifts/clock', { employeeId: e.id, what: 'IN' })))).map((r) => r.status).sort()).toEqual([200, 400]);
    await ok(s.call('POST', '/shifts/clock', { employeeId: e.id, what: 'OUT' }));
    expect((await sql(`SELECT status FROM khata.attendance WHERE employee_id=$1 AND day_date=$2`, [e.id, day]))[0].status).toBe('PRESENT');
    const r = (await ok(s.call('GET', `/reports/hours?from=${from}&to=${day}`))).rows[0];
    expect([r.name, r.days, r.late, r.open]).toEqual(['Kavin', '4', '1', '0']);
    expect(r.hoursMilli).toBeGreaterThanOrEqual(24740); // 8:00 + 7:30 + 9:15
    expect(r.hoursMilli).toBeLessThanOrEqual(24760);
    const other = await shop(), theirs = await ok(other.call('POST', '/staff', { name: 'X', salaryType: 'DAILY', salaryPaise: 100, joinedOn: day }));
    expect((await s.call('POST', '/shifts/clock', { employeeId: theirs.id, what: 'IN' })).status).toBe(404);
    await ok(s.call('DELETE', `/shifts/${night.id}`));
    expect((await s.call('GET', `/shifts?from=${from}`)).body.shifts).toHaveLength(1);
  });
});

describe('Home', () => {
  it('shows the chosen cards for one person and figures for chosen days', async () => {
    const s = await shop(), c = await party(s, 'CUSTOMER', 'Meena'), i = await item(s, 'Rice');
    await bill(s, 'SALE', c.id, [line(i, 1, 10000)], { billDate: addDays(day, -40), paidPaise: 4000, mode: 'CASH' });
    await bill(s, 'SALE', c.id, [line(i, 2, 10000)]);
    const now = await ok(s.call('GET', '/dashboard'));
    expect([now.period.salesPaise, now.period.step, now.cards.length]).toEqual([20000, 'day', 6]);
    const then = await ok(s.call('GET', `/dashboard?from=${addDays(day, -60)}&to=${addDays(day, -30)}`));
    expect([then.period.salesPaise, then.period.inPaise, then.period.billCount]).toEqual([10000, 4000, 1]);
    const long = await ok(s.call('GET', `/dashboard?from=${addDays(day, -300)}&to=${day}`));
    expect([long.period.step, long.period.salesPaise]).toEqual(['month', 30000]);
    expect((await s.call('GET', `/dashboard?from=${day}&to=${addDays(day, -1)}`)).status).toBe(400);
    await ok(s.call('PUT', '/home', { cards: ['due', 'figures'] }));
    expect((await ok(s.call('GET', '/dashboard'))).cards).toEqual(['due', 'figures']);
    for (const cards of [[], ['x'], ['due', 'due']]) expect((await s.call('PUT', '/home', { cards })).status).toBe(400);
  });
});

describe('ratings', () => {
  it('only a finished order can be rated, once, and hiding words keeps the stars', async () => {
    const s = await shop({ allowNegativeStock: true }), i = await item(s, 'Rice', { online: true });
    await ok(s.call('PUT', '/store', { slug: `rated-${n}`, enabled: true, delivers: false, deliveryPaise: 0, minOrderPaise: 0, showRatings: true }));
    const order = async () => (await t.http('POST', `/public/store/rated-${n}/orders`, { clientId: randomUUID(), name: 'Meena Kumari', mobile: '9811111111', lines: [{ itemId: i.id, qtyMilli: 1000 }] })).body;
    const o = await order(), rate = (stars: number, text?: string) => t.http('POST', `/public/orders/${o.trackToken}/rating`, { stars, text });
    expect((await rate(5)).status).toBe(403);
    await sql(`UPDATE khata.store_orders SET status='DONE' WHERE business_id=$1`, [s.id]);
    expect((await rate(6)).status).toBe(400);
    expect((await Promise.all([rate(5), rate(5)])).map((r) => r.status)).toEqual([200, 200]);
    await rate(2, 'Rice was old');
    const mine = await ok(s.call('GET', '/ratings'));
    expect([mine.count, mine.average, mine.rows[0].text]).toEqual([1, 2, 'Rice was old']);
    await ok(s.call('PATCH', `/ratings/${mine.rows[0].id}`, { reply: 'We will replace it' }));
    let open = (await t.http('GET', `/public/store/rated-${n}`)).body.ratings;
    expect(open.rows).toEqual([{ name: 'Meena', stars: 2, text: 'Rice was old', reply: 'We will replace it', ratedOn: day }]);
    await ok(s.call('PATCH', `/ratings/${mine.rows[0].id}`, { hidden: true }));
    open = (await t.http('GET', `/public/store/rated-${n}`)).body.ratings;
    expect([open.count, open.average, open.rows]).toEqual([1, 2, []]);
    expect((await t.http('GET', `/public/orders/${o.trackToken}`)).body.rating).toEqual({ stars: 2, text: 'Rice was old', reply: 'We will replace it' });
    expect(await news(s, 'RATING')).toHaveLength(1);
  });
  it('a customer rates through the statement link, with its PIN', async () => {
    const s = await shop(), c = await party(s, 'CUSTOMER', 'Ravi', { openingPaise: 100 }), sup = await party(s, 'SUPPLIER', 'Anand', { openingPaise: -100 });
    await ok(s.call('PATCH', `/parties/${c.id}/link`, { pin: '4821' }));
    const send = (token: string, b: object) => t.http('POST', `/public/statement/${token}/rating`, b);
    expect((await send(c.shareToken, { stars: 4 })).status).toBe(403);
    expect((await send(c.shareToken, { stars: 4, pin: '4821' })).body).toEqual({ stars: 4, text: null, reply: null });
    expect((await t.http('POST', `/public/statement/${c.shareToken}`, { pin: '4821' })).body.rating.stars).toBe(4);
    expect((await send(sup.shareToken, { stars: 5 })).status).toBe(403);
    expect((await send('0'.repeat(36), { stars: 5 })).status).toBe(404);
  });
});
