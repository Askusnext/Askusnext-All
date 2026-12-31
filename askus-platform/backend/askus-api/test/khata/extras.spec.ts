import { createECDH, createVerify, generateKeyPairSync, randomBytes, randomUUID } from 'crypto';
import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { DataSource } from 'typeorm';
import { generateVAPIDKeys } from 'web-push';
import { addDays, todayIST } from '../../src/khata/common/util';
import { JobsService } from '../../src/khata/jobs.service';
import { start } from './setup';

const day = todayIST();
const SUPPORT = '9770000099';
let t: Awaited<ReturnType<typeof start>>;
/** Stands in for Google and for a browser's push service. */
let outside: Server;
let base = '';
const seen: { url: string; headers: IncomingMessage['headers']; body: Buffer }[] = [];
let answer: Record<string, number> = {};
const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
beforeAll(async () => {
  outside = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    seen.push({ url: req.url!, headers: req.headers, body: Buffer.concat(parts) });
    res.writeHead(answer[req.url!] ?? 200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url === '/token' ? { access_token: 'google-token', expires_in: 3600 } : {}));
  }).listen(0);
  base = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
  const vapid = generateVAPIDKeys();
  t = await start('extras', {
    KHATA_SUPPORT_MOBILES: `${SUPPORT}, not a number`, KHATA_VAPID_PUBLIC_KEY: vapid.publicKey, KHATA_VAPID_PRIVATE_KEY: vapid.privateKey, KHATA_FCM_API_URL: `${base}/fcm`,
    KHATA_FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'khata', client_email: 'push@khata.example', token_uri: `${base}/token`, private_key: google.privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  });
});
afterAll(async () => { await t.app.close(); outside.close(); });
let n = 0;
const shop = async (d: object = {}) => {
  const s = await (await t.login(`96000000${String(++n).padStart(2, '0')}`)).shop({ name: `Shop ${n}`, ...d });
  const regular = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Regular' })).body.id as string;
  return { ...s, sale: (lines: object[], x: object = {}) => ({ type: 'SALE', partyId: regular, billDate: day, lines, ...x }) };
};
type S = Awaited<ReturnType<typeof shop>>;
/** Someone with a job in the shop, signed in on their own phone. */
const helper = async (s: S, mobile: string, d: object = { role: 'STAFF' }) => {
  expect((await s.call('POST', '/team', { mobile, name: `Helper ${mobile.slice(-2)}`, ...d })).status).toBe(201);
  const u = await t.login(mobile);
  return { ...u, shop: (method: string, path: string, body?: unknown) => u.call(method, `/businesses/${s.id}${path}`, body) };
};
const item = async (s: S, d: object = {}) => (await s.call('POST', '/items', { name: `Item ${randomUUID().slice(0, 6)}`, kind: 'PRODUCT', unit: 'pcs', salePricePaise: 10000, purchasePricePaise: 6000, gstBps: 0, openingMilli: 100_000, ...d })).body;
const line = (i: { id: string; name: string }, d: object = {}) => ({ itemId: i.id, name: i.name, unit: 'pcs', qtyMilli: 1000, pricePaise: 10000, ...d });

describe('sizes and colours', () => {
  const set = (variants: object[], d: object = {}) => ({ name: 'Cotton shirt', optionNames: ['Size', 'Colour'], unit: 'pcs', gstBps: 500, category: 'Clothes', variants, ...d });
  it('makes one item for each, changes them together, and lets an old item join', async () => {
    const s = await shop();
    const old = await item(s, { name: 'Shirt M red', barcode: 'OLD-1' });
    const made = await s.call('POST', '/item-groups', set([{ itemId: old.id, options: ['M', 'Red'], salePricePaise: 50000 }, { options: ['L', 'Red'], salePricePaise: 55000, openingMilli: 7000, barcode: 'SH-L-R' }]));
    expect(made.status).toBe(201);
    const [m, l] = made.body.items;
    expect([m.id, m.name, m.stockMilli, m.category]).toEqual([old.id, 'Cotton shirt, M, Red', 100_000, 'Clothes']);
    expect([l.name, l.stockMilli, l.salePricePaise, l.gstBps]).toEqual(['Cotton shirt, L, Red', 7000, 55000, 500]);
    // Any words, in any order.
    for (const q of ['red shirt', 'shirt l', 'SH-L-R']) expect((await s.call('GET', `/items?q=${encodeURIComponent(q)}`)).body.map((i: { name: string }) => i.name)).toContain('Cotton shirt, L, Red');
    expect((await s.call('GET', '/items?q=shirt blue')).body).toHaveLength(0);
    expect((await s.call('GET', `/items/${l.id}`)).body).toMatchObject({ groupName: 'Cotton shirt', optionNames: ['Size', 'Colour'], options: ['L', 'Red'] });
    // Two swap places, one is added, and the name changes on all of them.
    const id = made.body.id;
    const next = await s.call('PUT', `/item-groups/${id}`, set([{ itemId: m.id, options: ['L', 'Red'], salePricePaise: 50000 }, { itemId: l.id, options: ['M', 'Red'], salePricePaise: 55000 }, { options: ['S', 'Blue'], salePricePaise: 45000 }], { name: 'Linen shirt' }));
    expect(next.body.items.map((i: { name: string }) => i.name)).toEqual(['Linen shirt, L, Red', 'Linen shirt, M, Red', 'Linen shirt, S, Blue']);
    // The order it was typed in is the order everyone sees, also after moving one to the front.
    const turned = await s.call('PUT', `/item-groups/${id}`, set([next.body.items[2], next.body.items[0], next.body.items[1]].map((i) => ({ itemId: i.id, options: i.options, salePricePaise: i.salePricePaise })), { name: 'Linen shirt' }));
    expect(turned.body.items.map((i: { options: string[] }) => i.options[0])).toEqual(['S', 'L', 'M']);
    expect((await s.call('GET', '/items?q=Linen')).body.map((i: { options: string[] }) => i.options[0])).toEqual(['S', 'L', 'M']);
    // Leaving one out by mistake is refused; taking it out on purpose archives it.
    const two = [{ itemId: m.id, options: ['L', 'Red'], salePricePaise: 50000 }, { itemId: l.id, options: ['M', 'Red'], salePricePaise: 55000 }];
    expect((await s.call('PUT', `/item-groups/${id}`, set(two))).status).toBe(409);
    const gone = next.body.items[2].id;
    expect((await s.call('PUT', `/item-groups/${id}`, set(two, { removeIds: [gone] }))).body.items).toHaveLength(2);
    expect((await s.call('GET', '/items?archived=true')).body.map((i: { id: string }) => i.id)).toEqual([gone]);
    // Its price can be changed alone, its name cannot.
    expect((await s.call('PATCH', `/items/${m.id}`, { salePricePaise: 51000 })).status).toBe(200);
    expect((await s.call('PATCH', `/items/${m.id}`, { name: 'Other' })).status).toBe(400);
    expect((await s.call('POST', '/bills', s.sale([line(m)]))).body.lines[0].name).toBe('Cotton shirt, M, Red');
  });
  it('refuses the same one twice, missing options, a used barcode and another shop\'s item', async () => {
    const s = await shop();
    const other = await item(await shop());
    await item(s, { barcode: 'TAKEN' });
    const v = (options: string[], d: object = {}) => ({ options, salePricePaise: 100, ...d });
    expect((await s.call('POST', '/item-groups', set([v(['M', 'Red']), v(['m', 'red'])]))).status).toBe(400);
    expect((await s.call('POST', '/item-groups', set([v(['M'])]))).status).toBe(400);
    expect((await s.call('POST', '/item-groups', set([v(['M', 'Red'], { barcode: 'TAKEN' })]))).status).toBe(409);
    expect((await s.call('POST', '/item-groups', set([v(['M', 'Red'], { itemId: other.id })]))).status).toBe(400);
    expect((await s.call('GET', '/items')).body).toHaveLength(1);
    const staff = await helper(s, '9770000001');
    expect((await staff.shop('POST', '/item-groups', set([v(['M', 'Red'])]))).status).toBe(403);
  });
});

describe('coupons', () => {
  it('takes the right amount off, with GST inside or on top, and shows it on the bill', async () => {
    const s = await shop({ gstin: '33ABCDE1234F1Z5', stateCode: '33' });
    const inside = await item(s, { gstBps: 1800, taxInclusive: true, salePricePaise: 11800 }), top = await item(s, { gstBps: 1800 });
    const lines = [line(inside, { pricePaise: 11800, gstBps: 1800, taxInclusive: true }), line(top, { gstBps: 1800, discountPaise: 1000 })];
    expect((await s.call('POST', '/coupons', { code: 'save10', percentBps: 1000, maxPaise: 1500 })).body.code).toBe('SAVE10');
    expect((await s.call('POST', '/coupons', { code: 'FLAT50', amountPaise: 5000, minBillPaise: 20000 })).status).toBe(201);
    expect((await s.call('POST', '/coupons', { code: 'BOTH', amountPaise: 5000, percentBps: 100 })).status).toBe(400);
    expect((await s.call('POST', '/coupons', { code: 'FLAT50', amountPaise: 1 })).status).toBe(409);
    const plain = (await s.call('POST', '/bills', s.sale(lines))).body;
    expect(plain.totalPaise).toBe(22400); // 118 + 90 with 18% on top = 224.20, rounded to a rupee
    const flat = (await s.call('POST', '/bills', s.sale(lines, { couponCode: 'flat50' }))).body;
    expect([flat.couponCode, flat.totalPaise]).toEqual(['FLAT50', 17400]);
    expect(flat.lines.reduce((x: number, l: { couponPaise: number }) => x + l.couponPaise, 0)).toBe(flat.couponPaise);
    expect(flat.lines[1].discountPaise).toBe(1000 + flat.lines[1].couponPaise);
    // 10% would be 22.42, but it stops at 15.
    expect((await s.call('POST', '/bills', s.sale(lines, { couponCode: 'SAVE10' }))).body.totalPaise).toBe(20900);
    expect((await s.call('POST', '/bills', s.sale([lines[0]], { couponCode: 'FLAT50' }))).status).toBe(400);
    expect((await s.call('POST', '/bills', s.sale(lines, { type: 'ESTIMATE', couponCode: 'SAVE10' }))).status).toBe(400);
    expect((await s.call('POST', '/coupons/check', { code: 'SAVE10', totalPaise: 22420 })).body).toMatchObject({ offPaise: 1500, percentBps: 1000, maxPaise: 1500 });
    expect((await s.call('GET', `/bills/${flat.id}/pdf`)).type).toBe('application/pdf');
  });
  it('stops at its limits, even when two bills use the last one at the same moment', async () => {
    const s = await shop();
    const i = await item(s);
    const buyer = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Asha', mobile: '9811200001' })).body;
    await s.call('POST', '/coupons', { code: 'ONCE', amountPaise: 1000, maxUses: 1 });
    const two = await Promise.all([1, 2].map(() => s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'ONCE' }))));
    expect(two.map((r) => r.status).sort()).toEqual([201, 400]);
    const bill = two.find((r) => r.status === 201)!.body;
    // Changing the bill keeps its coupon. Cancelling it gives the coupon back.
    expect((await s.call('PUT', `/bills/${bill.id}`, s.sale([line(i, { qtyMilli: 2000 })], { couponCode: 'ONCE' }))).body.totalPaise).toBe(19000);
    await s.call('POST', `/bills/${bill.id}/cancel`);
    expect((await s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'ONCE' }))).status).toBe(201);
    expect((await s.call('GET', '/coupons')).body[0]).toMatchObject({ usedCount: 1, givenPaise: 1000 });
    const each = (await s.call('POST', '/coupons', { code: 'EACH', amountPaise: 1000, perCustomerUses: 1 })).body;
    expect((await s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'EACH', partyId: null, paidPaise: 9000, mode: 'CASH' }))).body.message).toMatch(/Choose the customer/);
    expect((await s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'EACH', partyId: buyer.id }))).status).toBe(201);
    expect((await s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'EACH', partyId: buyer.id }))).status).toBe(400);
    await s.call('PUT', `/coupons/${each.id}`, { code: 'EACH', amountPaise: 1000, active: false });
    expect((await s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'EACH', partyId: buyer.id }))).body.message).toMatch(/stopped/);
    await s.call('POST', '/coupons', { code: 'LATE', amountPaise: 1000, startsOn: addDays(day, -5), endsOn: addDays(day, -1) });
    expect((await s.call('POST', '/bills', s.sale([line(i)], { couponCode: 'LATE' }))).body.message).toMatch(/ended/);
    expect((await (await shop()).call('POST', '/coupons/check', { code: 'EACH', totalPaise: 5000 })).status).toBe(400);
    expect((await (await helper(s, '9770000002')).shop('GET', '/coupons')).status).toBe(403);
  });
  it('works in the online shop and carries over to the bill', async () => {
    const s = await shop();
    const i = await item(s, { name: 'Rice', online: true, gstBps: 500 });
    await s.call('PUT', '/store', { slug: 'extras-shop', enabled: true, delivers: true, deliveryPaise: 4000, minOrderPaise: 0 });
    await s.call('POST', '/coupons', { code: 'WEB', percentBps: 2000, online: true, perCustomerUses: 1 });
    await s.call('POST', '/coupons', { code: 'INSHOP', percentBps: 5000 });
    const lines = [{ itemId: i.id, qtyMilli: 3000 }];
    expect((await t.http('GET', '/public/store/extras-shop')).body.coupons).toBe(true);
    const tried = await t.http('POST', '/public/store/extras-shop/coupon', { code: 'web', mobile: '9822300001', lines });
    expect(tried.body).toEqual({ code: 'WEB', offPaise: 6300 }); // 20% of 315
    expect((await t.http('POST', '/public/store/extras-shop/coupon', { code: 'INSHOP', mobile: '9822300001', lines })).status).toBe(400);
    const order = () => t.http('POST', '/public/store/extras-shop/orders', { clientId: randomUUID(), name: 'Buyer', mobile: '9822300001', address: '1 Main St', couponCode: 'WEB', lines });
    const placed = await order();
    expect(placed.status).toBe(201);
    expect((await order()).status).toBe(400);
    const o = (await s.call('GET', '/orders')).body.find((x: { couponCode: string }) => x.couponCode === 'WEB');
    expect(o.totalPaise).toBe(29200); // 315 less 63, plus 40 to deliver
    expect((await t.http('GET', `/public/orders/${placed.body.trackToken}`)).body).toMatchObject({ couponCode: 'WEB', totalPaise: 29200 });
    const b = await s.call('POST', `/orders/${o.id}/bill`, { paid: true, mode: 'ONLINE' });
    expect(b.body.message).toBeUndefined();
    const bill = (await s.call('GET', '/bills?type=SALE')).body.rows[0];
    expect((await s.call('GET', `/bills/${bill.id}`)).body).toMatchObject({ couponCode: 'WEB', totalPaise: 29200, paidPaise: 29200 });
  });
});

describe('approvals', () => {
  it('holds back what goes over a limit, and does exactly what was asked once approved', async () => {
    const s = await shop();
    const i = await item(s);
    await s.call('PATCH', '', { approveDiscountBps: 1000, approveReturnPaise: 0, approvePurchasePaise: 500_000 });
    const staff = await helper(s, '9770000003');
    expect((await staff.shop('POST', '/bills', s.sale([line(i, { discountPaise: 1000 })]))).status).toBe(201);
    const over = s.sale([line(i, { discountPaise: 1500 })], { clientId: randomUUID() });
    const refused = await staff.shop('POST', '/bills', over);
    expect([refused.status, refused.body.code]).toEqual([403, 'APPROVAL']);
    expect(refused.body.message).toMatch(/15% below/);
    // A lower price typed in is a discount too, and so is a price below a customer's own price list.
    expect((await staff.shop('POST', '/bills', s.sale([line(i, { pricePaise: 8000 })]))).status).toBe(403);
    expect((await s.call('POST', '/bills', s.sale([line(i, { pricePaise: 8000 })]))).status).toBe(201);
    expect((await staff.shop('POST', '/bills', s.sale([line(i)], { type: 'SALE_RETURN' }))).status).toBe(403);

    const asked = await staff.shop('POST', '/approvals', { clientId: randomUUID(), kind: 'BILL', bill: over, note: 'Old customer' });
    expect(asked.status).toBe(201);
    expect((await staff.shop('POST', '/approvals', { kind: 'BILL', bill: s.sale([line(i)]) })).status).toBe(400);
    expect((await staff.shop('POST', `/approvals/${asked.body.id}/approve`, {})).status).toBe(403);
    expect((await s.call('GET', '/notifications')).body.rows[0].title).toMatch(/Helper 03 asks/);
    const before = (await s.call('GET', `/items/${i.id}`)).body.stockMilli;
    const both = await Promise.all([1, 2].map(() => s.call('POST', `/approvals/${asked.body.id}/approve`, { note: 'Fine' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await s.call('GET', `/items/${i.id}`)).body.stockMilli).toBe(before - 1000);
    const mine = (await staff.shop('GET', '/approvals')).body.rows[0];
    expect(mine).toMatchObject({ status: 'APPROVED', answer: 'Fine', mine: true });
    expect((await s.call('GET', `/bills/${mine.billId}`)).body.totalPaise).toBe(8500);
    const news = (await staff.shop('GET', '/notifications')).body.rows;
    expect(news[0]).toMatchObject({ title: expect.stringMatching(/^Approved/), link: `/app/bills/view?id=${mine.billId}` });
    // Only the person who asked is told.
    expect((await s.call('GET', '/notifications')).body.rows.some((r: { title: string }) => r.title.startsWith('Approved'))).toBe(false);
  });
  it('covers changing and cancelling a bill, and purchase orders', async () => {
    const s = await shop();
    const i = await item(s);
    const supplier = (await s.call('POST', '/parties', { type: 'SUPPLIER', name: 'Mill' })).body;
    const bill = (await s.call('POST', '/bills', s.sale([line(i)]))).body;
    const staff = await helper(s, '9770000004');
    expect((await staff.shop('POST', `/bills/${bill.id}/cancel`)).body.code).toBe('APPROVAL');
    expect((await staff.shop('PUT', `/bills/${bill.id}`, s.sale([line(i, { qtyMilli: 2000 })]))).body.code).toBe('APPROVAL');
    const edit = await staff.shop('POST', '/approvals', { kind: 'BILL_EDIT', billId: bill.id, bill: s.sale([line(i, { qtyMilli: 2000 })]) });
    expect((await staff.shop('POST', '/approvals', { kind: 'BILL_EDIT', billId: bill.id, bill: s.sale([line(i, { qtyMilli: 2000 })]) })).status).toBe(409);
    await s.call('POST', `/approvals/${edit.body.id}/approve`, {});
    expect((await s.call('GET', `/bills/${bill.id}`)).body.totalPaise).toBe(20000);
    const cancel = await staff.shop('POST', '/approvals', { kind: 'BILL_CANCEL', billId: bill.id });
    await s.call('POST', `/approvals/${cancel.body.id}/reject`, { note: 'No' });
    expect((await s.call('GET', `/bills/${bill.id}`)).body.cancelledAt).toBeNull();
    const again = await staff.shop('POST', '/approvals', { kind: 'BILL_CANCEL', billId: bill.id });
    expect((await staff.shop('POST', `/approvals/${again.body.id}/withdraw`)).status).toBe(200);
    expect((await s.call('POST', `/approvals/${again.body.id}/approve`, {})).status).toBe(409);

    const role = (await s.call('POST', '/roles', { name: 'Buyer', permissions: ['orders'] })).body.roles[0];
    await s.call('PATCH', '', { approvePurchasePaise: 100_000 });
    const keeper = await helper(s, '9770000005', { role: 'STAFF', roleId: role.id });
    const order = (qty: number) => ({ partyId: supplier.id, orderDate: day, lines: [{ itemId: i.id, name: i.name, unit: 'pcs', qtyMilli: qty * 1000, pricePaise: 6000 }] });
    expect((await keeper.shop('POST', '/purchase-orders', order(10))).status).toBe(201);
    expect((await keeper.shop('POST', '/purchase-orders', order(20))).body.code).toBe('APPROVAL');
    const po = await keeper.shop('POST', '/approvals', { kind: 'PURCHASE_ORDER', order: order(20) });
    await s.call('POST', `/approvals/${po.body.id}/approve`, {});
    expect((await s.call('GET', '/purchase-orders')).body[0].totalPaise).toBe(120_000);
    // Someone may not lift the limits that hold them back.
    const boss = (await s.call('POST', '/roles', { name: 'Clerk', permissions: ['shop'] })).body.roles.find((r: { name: string }) => r.name === 'Clerk');
    const clerk = await helper(s, '9770000006', { role: 'STAFF', roleId: boss.id });
    expect((await clerk.shop('PATCH', '', { approvePurchasePaise: null })).status).toBe(403);
    expect((await clerk.shop('PATCH', '', { name: 'New name' })).status).toBe(200);
    // Another shop cannot see or answer any of it.
    const other = await shop();
    expect((await other.call('GET', '/approvals')).body.rows).toHaveLength(0);
    expect((await other.call('POST', `/approvals/${po.body.id}/reject`, {})).status).toBe(404);
  });
});

describe('support tickets', () => {
  it('goes from the shop to Askus and back, and shows nobody else\'s', async () => {
    const s = await shop();
    const staff = await helper(s, '9770000007'), other = await helper(s, '9770000008');
    const support = await t.login(SUPPORT);
    expect((await support.call('GET', '/auth/me')).body.support).toBe(true);
    expect((await staff.call('GET', '/auth/me')).body.support).toBe(false);
    const made = await staff.shop('POST', '/tickets', { topic: 'PROBLEM', subject: 'Printer', text: 'It prints half a page' });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect((await other.shop('GET', '/tickets')).body).toHaveLength(0);
    expect((await other.shop('GET', `/tickets/${id}`)).status).toBe(404);
    expect((await s.call('GET', '/tickets')).body).toHaveLength(1);
    expect((await (await shop()).call('GET', `/tickets/${id}`)).status).toBe(404);
    for (const path of ['', `/${id}`]) expect((await staff.call('GET', `/support/tickets${path}`)).status).toBe(403);
    expect((await t.http('GET', '/support/tickets')).status).toBe(401);
    expect((await support.call('GET', '/support/tickets?status=OPEN')).body[0]).toMatchObject({ id, shopName: expect.any(String), byName: 'Helper 07' });
    const answered = await support.call('POST', `/support/tickets/${id}/messages`, { text: 'Choose A4 in the printer settings' });
    expect(answered.body).toMatchObject({ status: 'ANSWERED' });
    // Answering tickets does not open the shop's books.
    expect((await support.call('GET', `/businesses/${s.id}/parties`)).status).toBeGreaterThanOrEqual(403);
    expect((await staff.shop('GET', '/notifications')).body.rows[0]).toMatchObject({ title: 'Askus answered: Printer', link: `/app/help?id=${id}` });
    expect((await staff.shop('POST', `/tickets/${id}/close`)).body.status).toBe('CLOSED');
    expect((await staff.shop('POST', `/tickets/${id}/messages`, { text: 'Again' })).body).toMatchObject({ status: 'OPEN', messages: [{ fromSupport: false }, { fromSupport: true, byName: null }, { text: 'Again' }] });
    expect((await t.http('GET', '/public/help')).body.length).toBeGreaterThan(5);
  });
});

describe('notifications on phones', () => {
  it('reach the right people, stop after logging out, and forget phones that are gone', async () => {
    const s = await shop();
    const staff = await helper(s, '9770000009'), manager = await helper(s, '9770000010', { role: 'MANAGER' });
    await t.app.get(JobsService).drain();
    const ecdh = createECDH('prime256v1');
    const web = (name: string) => ({ kind: 'WEB', token: `${base}/browser/${name}-${'x'.repeat(20)}`, keys: { p256dh: ecdh.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') } });
    const phone = (name: string) => ({ kind: 'APP', token: `phone-${name}-${'x'.repeat(20)}` });
    expect((await manager.call('POST', '/auth/push', web('manager'))).status).toBe(204);
    expect((await manager.call('POST', '/auth/push', phone('manager'))).status).toBe(204);
    expect((await staff.call('POST', '/auth/push', phone('staff'))).status).toBe(204);
    // Never post to an address that is not a browser maker's push service.
    for (const token of ['https://evil.example/aaaaaaaaaaaaaaaa', 'http://169.254.169.254/latest/meta-data', 'https://fcm.googleapis.com.evil.example/xxxxx', 'https://user@fcm.googleapis.com:8443/xxxxx']) expect((await staff.call('POST', '/auth/push', { ...web('x'), token })).status).toBe(400);

    await s.call('PATCH', '', { approveDiscountBps: 0 });
    const i = await item(s);
    seen.length = 0;
    const ask = async () => { await staff.shop('POST', '/approvals', { kind: 'BILL', bill: s.sale([line(i, { discountPaise: 1500 })]) }); await t.app.get(JobsService).drain(); };
    await ask();
    const pushed = () => seen.filter((x) => x.url !== '/token');
    expect(pushed().map((x) => x.url.split('/')[1]).sort()).toEqual(['browser', 'fcm']);
    const fcm = seen.find((x) => x.url.startsWith('/fcm'))!;
    expect(fcm.url).toBe('/fcm/projects/khata/messages:send');
    expect(fcm.headers.authorization).toBe('Bearer google-token');
    expect(JSON.parse(fcm.body.toString()).message).toMatchObject({ token: phone('manager').token, data: { link: '/app/approvals', shop: s.id } });
    const [head, body, sig] = new URLSearchParams(seen.find((x) => x.url === '/token')!.body.toString()).get('assertion')!.split('.');
    expect(createVerify('RSA-SHA256').update(`${head}.${body}`).verify(google.publicKey, sig, 'base64url')).toBe(true);
    const browser = seen.find((x) => x.url.startsWith('/browser'))!;
    expect(browser.headers['content-encoding']).toBe('aes128gcm');
    expect(browser.body.includes('discount')).toBe(false);

    // A browser that is gone is forgotten.
    answer = { [browser.url]: 410 };
    seen.length = 0; await ask();
    expect(pushed()).toHaveLength(2);
    seen.length = 0; await ask();
    expect(pushed().map((x) => x.url.split('/')[1])).toEqual(['fcm']);
    // Nothing goes to a phone after logging out.
    await t.http('POST', '/auth/logout', { refreshToken: manager.refreshToken });
    seen.length = 0; await ask();
    expect(pushed()).toHaveLength(0);
    expect((await t.app.get(DataSource).query(`SELECT count(*)::int AS n FROM khata.jobs WHERE kind='push' AND status<>'DONE'`))[0].n).toBe(0);
  });
});

describe('photo of a bill', () => {
  it('fills in a purchase, matched to the shop\'s own supplier and items', async () => {
    const s = await shop({ gstin: '33ABCDE1234F1Z5', stateCode: '33' });
    const supplier = (await s.call('POST', '/parties', { type: 'SUPPLIER', name: 'Sri Balaji Traders' })).body;
    const soap = await item(s, { name: 'Medimix soap 125 g' });
    await item(s, { name: 'Medimix soap 75 g' });
    const cell = (text: string, x: number, y: number) => ({ text, x, y, w: text.length * 9, h: 16 });
    const rows = [[['SRI BALAJI TRADERS', 300]], [['Invoice No: SB/118', 20], [`Date: ${day.split('-').reverse().join('/')}`, 600]], [['Item', 20], ['Qty', 400], ['Rate', 520], ['Amount', 680]], [['Medimix Soap 125gm', 20], ['10', 400], ['38.50', 520], ['385.00', 680]], [['Rava 1kg', 20], ['5', 400], ['52.00', 520], ['260.00', 680]], [['Total', 520], ['645.00', 680]]] as [string, number][][];
    const cells = rows.flatMap((r, k) => r.map(([text, x]) => cell(text, x, 20 + k * 40)));
    const r = await s.call('POST', '/bills/read', { cells });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ supplier: { id: supplier.id }, referenceNo: 'SB/118', billDate: day, totalPaise: 64500, warnings: [] });
    expect(r.body.lines.map((l: { itemId: string; qtyMilli: number; pricePaise: number }) => [l.itemId, l.qtyMilli, l.pricePaise])).toEqual([[soap.id, 10_000, 3850], [null, 5000, 5200]]);
    // Reading saves nothing.
    expect((await s.call('GET', '/bills')).body.rows).toHaveLength(0);
    await s.call('POST', '/bills', { type: 'PURCHASE', partyId: supplier.id, referenceNo: 'sb/118', billDate: day, lines: [line(soap)] });
    expect((await s.call('POST', '/bills/read', { cells })).body.warnings[0]).toMatch(/already saved/);
    expect((await s.call('POST', '/bills/read', { cells: [cell('hello', 1, 1)] })).status).toBe(400);
    expect((await s.call('POST', '/bills/read', { cells: Array(1501).fill(cell('a', 1, 1)) })).status).toBe(400);
  });
});
