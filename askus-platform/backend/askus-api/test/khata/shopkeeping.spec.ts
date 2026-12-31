import { start } from './setup';
import { addDays, monthDay, todayIST } from '../../src/khata/common/util';

type Shop = Awaited<ReturnType<Awaited<ReturnType<Awaited<ReturnType<typeof start>>['login']>>['shop']>>;
let t: Awaited<ReturnType<typeof start>>, me: Awaited<ReturnType<typeof t.login>>, shop: Shop, ravi: string, milk: string;
const today = todayIST();
const line = (o: object = {}) => ({ itemId: milk, name: 'Milk', unit: 'l', qtyMilli: 30_000, pricePaise: 60_00, gstBps: 0, ...o });
const sale = (o: object = {}) => ({ type: 'SALE', partyId: ravi, billDate: today, lines: [line()], ...o });
const balance = async (id = ravi) => (await shop.call('GET', `/parties/${id}`)).body.balancePaise;

beforeAll(async () => {
  t = await start('shopkeeping');
  me = await t.login('9811100001');
  shop = await me.shop({ name: 'Gopal Dairy', upiId: 'gopal@okbank', phone: '9811100001', address: '12 Market Road, Pune' });
  ravi = (await shop.call('POST', '/parties', { type: 'CUSTOMER', name: 'Ravi Kumar', mobile: '9811100002' })).body.id;
  milk = (await shop.call('POST', '/items', { name: 'Milk', unit: 'l', salePricePaise: 60_00, purchasePricePaise: 50_00, openingMilli: 100_000 })).body.id;
});
afterAll(() => t.app.close());

describe('deleted entries', () => {
  it('lists a deleted khata entry and brings it back once, with its cash', async () => {
    const e = (await shop.call('POST', `/parties/${ravi}/entries`, { kind: 'GOT', amountPaise: 500_00, entryDate: today, mode: 'CASH', note: 'Part payment' })).body;
    expect(await balance()).toBe(-500_00);
    await shop.call('DELETE', `/entries/${e.id}`);
    expect(await balance()).toBe(0);
    const list = (await shop.call('GET', '/deleted/entries')).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: e.id, partyName: 'Ravi Kumar', amountPaise: 500_00, note: 'Part payment' });
    expect(list[0].voidedAt).toBeTruthy();
    const both = await Promise.all([1, 2].map(() => shop.call('POST', `/deleted/entries/${e.id}/restore`)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await balance()).toBe(-500_00);
    expect((await shop.call('GET', '/cash')).body.cashInHandPaise).toBe(500_00);
    expect((await shop.call('GET', '/deleted/entries')).body).toHaveLength(0);
    // Deleted again, it is the new one that shows, once.
    const back = both.find((r) => r.status === 200)!.body.id;
    await shop.call('DELETE', `/entries/${back}`);
    expect((await shop.call('GET', '/deleted/entries')).body.map((x: { id: string }) => x.id)).toEqual([back]);
    expect((await shop.call('GET', '/cash')).body.cashInHandPaise).toBe(0);
  });
  it('leaves out an entry that was only changed, and one that belongs to a bill', async () => {
    const e = (await shop.call('POST', `/parties/${ravi}/entries`, { kind: 'GAVE', amountPaise: 100_00, entryDate: today })).body;
    const now = (await shop.call('PATCH', `/entries/${e.id}`, { kind: 'GAVE', amountPaise: 120_00, entryDate: today })).body;
    const b = (await shop.call('POST', '/bills', sale({ lines: [line({ qtyMilli: 1000 })], paidPaise: 60_00, mode: 'CASH' }))).body;
    await shop.call('POST', `/bills/${b.id}/cancel`);
    const ids = (await shop.call('GET', '/deleted/entries')).body.map((x: { id: string }) => x.id);
    expect(ids).toHaveLength(1);
    expect(ids).not.toContain(e.id);
    expect((await shop.call('POST', `/deleted/entries/${e.id}/restore`)).status).toBe(409);
    expect((await shop.call('POST', `/deleted/entries/${now.id}/restore`)).status).toBe(404);
    await shop.call('DELETE', `/entries/${now.id}`);
  });
  it('does the same for the cashbook, and only for people who may', async () => {
    const e = (await shop.call('POST', '/cash', { direction: 'OUT', mode: 'CASH', amountPaise: 40_00, entryDate: today, category: 'Tea and food' })).body;
    await shop.call('DELETE', `/cash/${e.id}`);
    expect((await shop.call('GET', '/deleted/cash?q=tea')).body[0]).toMatchObject({ category: 'Tea and food', amountPaise: 40_00 });
    expect((await shop.call('POST', `/deleted/cash/${e.id}/restore`)).status).toBe(200);
    expect((await shop.call('POST', `/deleted/cash/${e.id}/restore`)).status).toBe(409);
    expect((await shop.call('GET', '/cash')).body.cashInHandPaise).toBe(-40_00);
    await shop.call('POST', '/team', { mobile: '9811100003', name: 'Helper', role: 'STAFF' });
    const helper = await t.login('9811100003'), other = await t.login('9811100004');
    for (const p of ['/deleted/entries', '/deleted/cash', '/stock-counts', '/monthly-bills', '/tally', '/gst-return?month=2026-04']) expect((await helper.call('GET', `/businesses/${shop.id}${p}`)).status).toBe(403);
    for (const p of ['/deleted/entries', '/card', '/old-bills']) expect((await other.call('GET', `/businesses/${shop.id}${p}`)).status).toBeGreaterThanOrEqual(403);
  });
});

describe('telling the customer', () => {
  it('writes what happened and where the account stands, in the language the shop chose', async () => {
    const e = (await shop.call('POST', `/parties/${ravi}/entries`, { kind: 'GAVE', amountPaise: 700_00, entryDate: today })).body;
    const m = (await shop.call('GET', `/entries/${e.id}/message`)).body;
    expect(m.message).toMatch(/^Hello Ravi Kumar, Gopal Dairy wrote ₹700 on your account on .+\. You now have .+ to pay\. See the details and pay by UPI here: http.+\/s\?t=[0-9a-f]{36}$/);
    expect(m.whatsapp).toBe(`https://wa.me/919811100002?text=${encodeURIComponent(m.message)}`);
    expect(m.sms).toContain('sms:+919811100002?body=');
    for (const lang of ['hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'pa', 'or']) {
      expect((await shop.call('PATCH', '', { messageLang: lang })).body.messageLang).toBe(lang);
      const x = (await shop.call('GET', `/entries/${e.id}/message`)).body.message;
      expect(x).toContain('Ravi Kumar'); expect(x).toContain('₹700'); expect(x).toContain('Gopal Dairy'); expect(x).toContain('2026'.slice(0, 2)); expect(x).not.toMatch(/[{}]|undefined|Hello/);
      expect((await shop.call('POST', '/reminders', { partyIds: [ravi], channel: 'WHATSAPP' })).body[0].message).not.toMatch(/[{}]|undefined|Hello/);
    }
    expect((await shop.call('PATCH', '', { messageLang: 'fr' })).status).toBe(400);
    await shop.call('PATCH', '', { messageLang: 'en' });
    await shop.call('DELETE', `/entries/${e.id}`);
    expect((await shop.call('GET', `/entries/${e.id}/message`)).status).toBe(404);
  });
  it('writes about a bill, also for a buyer without a number', async () => {
    const b = (await shop.call('POST', '/bills', sale({ lines: [line({ qtyMilli: 2000 })], paidPaise: 20_00, mode: 'CASH' }))).body;
    expect((await shop.call('GET', `/bills/${b.id}/message`)).body.message).toContain(`bill ${b.number} from Gopal Dairy`);
    expect((await shop.call('GET', `/bills/${b.id}/message`)).body.message).toContain('₹100 is left to pay.');
    const w = (await shop.call('POST', '/bills', { ...sale({ lines: [line({ qtyMilli: 1000 })], paidPaise: 60_00, mode: 'CASH' }), partyId: null, partyName: 'Walk-in' })).body;
    const m = (await shop.call('GET', `/bills/${w.id}/message`)).body;
    expect(m).toMatchObject({ sms: null }); expect(m.message).toContain('fully paid'); expect(m.message).not.toContain('http'); expect(m.whatsapp).toMatch(/^https:\/\/wa\.me\/\?text=/);
    for (const x of [b, w]) await shop.call('POST', `/bills/${x.id}/cancel`);
    expect((await shop.call('GET', `/bills/${b.id}/message`)).status).toBe(400);
  });
});

describe('business card', () => {
  it('draws every design as one card and as a sheet, and keeps the choice', async () => {
    const base = { color: '#0d5560', person: 'Gopal Sharma', role: 'Owner', tagline: 'Fresh milk every morning', qr: 'UPI' };
    for (const design of ['PLAIN', 'BAND', 'FULL', 'TOP', 'CORNER', 'FRAME', 'STRIPE', 'PAPER']) {
      const r = await shop.call('POST', '/card/pdf', { ...base, design });
      expect(r.status).toBe(200); expect(r.type).toBe('application/pdf'); expect(r.buf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(r.buf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
    }
    expect((await shop.call('POST', '/card/pdf', { ...base, design: 'FRAME', sheet: true })).buf.toString('latin1')).toContain('595.28');
    expect((await shop.call('PUT', '/card', { ...base, design: 'BAND' })).body).toMatchObject({ saved: true, card: { design: 'BAND', color: '#0D5560', person: 'Gopal Sharma' } });
    expect((await shop.call('POST', '/card/pdf', {})).status).toBe(200);
    const plain = await me.shop({ name: 'ਗੁਰੂ ਕਿਰਾਨਾ ਸਟੋਰ' });
    expect((await plain.call('PUT', '/card', { ...base, design: 'BAND' })).status).toBe(400);
    // Every script a shop may be named in, with the letters that once broke the PDF.
    for (const name of ['ਗੁਰੂ ਕਿਰਾਨਾ ਸਟੋਰ', 'శ్రీ క్రిష్ణ ట్రేడర్స్', 'ശ്രീ കൃഷ്ണ സ്റ്റോഴ്സ്', 'ಶ್ರೀ ಕೃಷ್ಣ ಸ್ಟೋರ್ಸ್', 'শ্রী কৃষ্ণ ভাণ্ডার', 'શ્રી કૃષ્ણ સ્ટોર', 'ଶ୍ରୀ କୃଷ୍ଣ ଷ୍ଟୋର', 'श्री कृष्ण स्टोर', 'ஸ்ரீ கிருஷ்ணா ஸ்டோர்ஸ்']) {
      await plain.call('PATCH', '', { name });
      expect((await plain.call('POST', '/card/pdf', { ...base, design: 'TOP', qr: 'CONTACT' })).status).toBe(200);
    }
    expect((await shop.call('POST', '/card/pdf', { ...base, design: 'NEON' })).status).toBe(400);
  });
});

describe('the counter', () => {
  it('shows what sells most often first', async () => {
    const a = (await shop.call('POST', '/items', { name: 'Aa biscuits', salePricePaise: 10_00 })).body.id;
    const names = async (q = '') => (await shop.call('GET', `/items?sort=sold&limit=5${q}`)).body.map((i: { name: string }) => i.name);
    const b = (await shop.call('POST', '/bills', sale({ lines: [line({ qtyMilli: 1000 })] }))).body;
    expect(await names()).toEqual(['Milk', 'Aa biscuits']);
    await shop.call('POST', `/bills/${b.id}/cancel`);
    expect((await names('&q=bis'))).toEqual(['Aa biscuits']);
    await shop.call('DELETE', `/items/${a}`);
  });
});

describe('printing', () => {
  it('makes a slip for a 58 or an 80 mm printer', async () => {
    const b = (await shop.call('POST', '/bills', sale({ lines: [line({ qtyMilli: 1000 })] }))).body;
    for (const [roll, wide] of [['58', '164.4'], ['80', '226.7']]) { const r = await shop.call('GET', `/bills/${b.id}/pdf?roll=${roll}`); expect(r.status).toBe(200); expect(r.buf.toString('latin1')).toContain(`[0 0 ${wide}`); }
    expect((await shop.call('GET', `/bills/${b.id}/pdf?roll=70`)).status).toBe(400);
    await shop.call('POST', `/bills/${b.id}/cancel`);
  });
});

describe('counting stock', () => {
  const stock = async (id = milk) => (await shop.call('GET', `/items/${id}`)).body.stockMilli;
  it('changes the stock by the difference, even when the shop sells while it counts', async () => {
    const tea = (await shop.call('POST', '/items', { name: 'Tea', salePricePaise: 10_00, purchasePricePaise: 8_00, openingMilli: 10_000 })).body.id;
    const n = (await shop.call('POST', '/stock-counts', {})).body;
    expect((await shop.call('POST', '/stock-counts', {})).body.id).toBe(n.id);
    expect((await shop.call('GET', `/stock-counts/${n.id}`)).body).toMatchObject({ status: 'OPEN', itemCount: 2, countedCount: 0 });
    expect((await shop.call('POST', `/stock-counts/${n.id}/finish`)).status).toBe(400);
    await shop.call('PUT', `/stock-counts/${n.id}/items/${milk}`, { countedMilli: 97_500 });
    await shop.call('PUT', `/stock-counts/${n.id}/items/${tea}`, { countedMilli: 10_000 });
    const sold = (await shop.call('POST', '/bills', sale({ lines: [line({ qtyMilli: 5000 })] }))).body;
    expect((await shop.call('GET', `/stock-counts/${n.id}?show=differ`)).body.rows).toMatchObject([{ id: milk, countedMilli: 97_500, seenMilli: 100_000, stockMilli: 95_000 }]);
    const done = (await shop.call('POST', `/stock-counts/${n.id}/finish`)).body;
    expect(done).toMatchObject({ status: 'DONE', countedCount: 2, differCount: 1, worthPaise: -125_00 });
    expect(await stock()).toBe(92_500);
    expect(await stock(tea)).toBe(10_000);
    expect((await shop.call('POST', `/stock-counts/${n.id}/finish`)).status).toBe(400);
    expect((await shop.call('PUT', `/stock-counts/${n.id}/items/${milk}`, { countedMilli: 1 })).status).toBe(400);
    await shop.call('POST', `/bills/${sold.id}/cancel`);
  });
  it('counts each place by itself, and can be stopped without a trace', async () => {
    const godown = (await shop.call('POST', '/locations', { name: 'Godown' })).body.id;
    await shop.call('POST', '/transfers', { toId: godown, lines: [{ itemId: milk, qtyMilli: 20_000 }], transferDate: today });
    const before = await stock(), n = (await shop.call('POST', '/stock-counts', { locationId: godown })).body;
    const moved = (await shop.call('GET', `/stock-counts/${n.id}`)).body.rows.find((r: { id: string }) => r.id === milk).stockMilli;
    await shop.call('PUT', `/stock-counts/${n.id}/items/${milk}`, { countedMilli: moved + 1000 });
    await shop.call('POST', `/stock-counts/${n.id}/finish`);
    expect(await stock()).toBe(before + 1000);
    const m = (await shop.call('POST', '/stock-counts', {})).body;
    await shop.call('PUT', `/stock-counts/${m.id}/items/${milk}`, { countedMilli: 0 });
    await shop.call('PUT', `/stock-counts/${m.id}/items/${milk}`, { countedMilli: null });
    expect((await shop.call('GET', `/stock-counts/${m.id}`)).body.countedCount).toBe(0);
    expect((await shop.call('POST', `/stock-counts/${m.id}/drop`)).body.map((x: { id: string }) => x.id)).not.toContain(m.id);
    expect(await stock()).toBe(before + 1000);
    expect((await shop.call('POST', '/stock-counts', { locationId: ravi })).status).toBe(400);
  });
});

describe('monthly bills', () => {
  it('makes each month once, for every month the server missed', async () => {
    const { BillRepeatsService } = await import('../../src/khata/bill-repeats.service');
    const { shopScope } = await import('../../src/khata/common/db');
    const run = (day: string) => shopScope.run(shop.id, () => t.app.get(BillRepeatsService).makeDue(shop.id, day));
    await shop.call('PATCH', '', { allowNegativeStock: false });
    const first = (await shop.call('POST', '/bills', sale())).body, start0 = await balance();
    expect((await shop.call('POST', '/monthly-bills', { billId: first.id, nextOn: addDays(today, -1), auto: true })).status).toBe(400);
    const list = (await shop.call('POST', '/monthly-bills', { billId: first.id, nextOn: today, payWithin: 7, auto: true })).body.rows;
    expect(list).toMatchObject([{ partyName: 'Ravi Kumar', totalPaise: 1800_00, auto: true, payWithin: 7, items: [{ name: 'Milk', qtyMilli: 30_000 }] }]);
    await run(today); await run(today);
    expect(await balance()).toBe(start0 + 1800_00);
    let r = (await shop.call('GET', '/monthly-bills')).body.rows[0];
    expect(r.nextOn).toBe(monthDay(today, 1)); expect(r.lastNumber).toBeTruthy();
    expect((await shop.call('GET', `/bills/${r.lastBillId}`)).body).toMatchObject({ billDate: today, dueDate: addDays(today, 7), paidPaise: 0 });
    // Not enough milk for the next one: it waits and says why, and is made once there is.
    await shop.call('POST', `/items/${milk}/stock`, { reason: 'OUT', qtyMilli: 30_000, moveDate: today });
    await run(monthDay(today, 1));
    r = (await shop.call('GET', '/monthly-bills')).body.rows[0];
    expect(r.problem).toMatch(/Milk/); expect(r.nextOn).toBe(monthDay(today, 1));
    await run(monthDay(today, 1));
    const news = (await shop.call('GET', '/notifications')).body, about = JSON.stringify(news);
    expect(about.match(/was not made/g)).toHaveLength(1);
    await shop.call('POST', `/items/${milk}/stock`, { reason: 'IN', qtyMilli: 100_000, moveDate: today });
    const tap = { dueOn: r.nextOn };
    const two = await Promise.all([1, 2].map(() => shop.call('POST', `/monthly-bills/${r.id}/make`, tap)));
    expect(two.map((x) => !!x.body.billId).sort()).toEqual([false, true]);
    expect((await shop.call('POST', `/monthly-bills/${r.id}/skip`, { dueOn: monthDay(today, 2) })).body.rows[0].nextOn).toBe(monthDay(today, 3));
    expect(await balance()).toBe(start0 + 3600_00);
    expect((await shop.call('PATCH', `/monthly-bills/${r.id}`, { auto: false })).body.rows[0]).toMatchObject({ auto: false, problem: null });
    expect((await shop.call('DELETE', `/monthly-bills/${r.id}`)).body.rows).toHaveLength(0);
    await shop.call('PATCH', '', { allowNegativeStock: true });
  });
  it('takes only a sale bill of a known customer', async () => {
    const w = (await shop.call('POST', '/bills', { ...sale({ lines: [line({ qtyMilli: 1000 })], paidPaise: 60_00, mode: 'CASH' }), partyId: null, partyName: 'Walk-in' })).body;
    expect((await shop.call('POST', '/monthly-bills', { billId: w.id, nextOn: today, auto: true })).status).toBe(400);
  });
});
