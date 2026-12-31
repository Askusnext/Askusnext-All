import { createHmac, randomUUID } from 'crypto';
import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { DataSource } from 'typeorm';
import { addDays, todayIST } from '../../src/khata/common/util';
import { JobsService } from '../../src/khata/jobs.service';
import { start } from './setup';

const day = todayIST();
let t: Awaited<ReturnType<typeof start>>;
let outside: Server;
/** Stands in for WhatsApp, Razorpay and the file bucket. */
const seen: { method: string; url: string; body: Buffer }[] = [];
const bucket = new Map<string, Buffer>();
let whatsapp: number[] = [];
beforeAll(async () => {
  outside = createServer(async (req: IncomingMessage, res) => {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    const body = Buffer.concat(parts), url = req.url!;
    seen.push({ method: req.method!, url, body });
    const json = (code: number, o: object) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (url.startsWith('/s3/')) {
      if (req.method === 'PUT') { bucket.set(url, body); return json(200, {}); }
      if (req.method === 'DELETE') { bucket.delete(url); return json(200, {}); }
      return bucket.has(url) ? res.end(bucket.get(url)) : json(404, {});
    }
    if (url.startsWith('/wa/')) { const code = whatsapp.shift() ?? 200; return json(code, code === 200 ? { messages: [{ id: `wamid.${randomUUID()}` }] } : {}); }
    return json(200, { id: `plink_${seen.length}`, short_url: 'https://rzp.example/pay' });
  }).listen(0);
  const base = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;
  t = await start('growth', {
    KHATA_WHATSAPP_API_URL: `${base}/wa`, WHATSAPP_TOKEN: 'x', WHATSAPP_PHONE_ID: '1', KHATA_WHATSAPP_REMINDER_TEMPLATE: 'due', KHATA_WHATSAPP_APP_SECRET: 'wa-secret', KHATA_WHATSAPP_VERIFY_TOKEN: 'v',
    KHATA_RAZORPAY_API_URL: `${base}/rzp`, RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', KHATA_RAZORPAY_WEBHOOK_SECRET: 'rzp-secret',
    KHATA_R2_ENDPOINT: `${base}/s3`, R2_ACCOUNT_ID: 'x', R2_BUCKET: 'khata', R2_ACCESS_KEY_ID: 'a', R2_SECRET_ACCESS_KEY: 'b',
  });
});
afterAll(async () => { await t.app.close(); outside.close(); });
let n = 0;
const shop = async (d: object = {}) => (await t.login(`95000000${String(++n).padStart(2, '0')}`)).shop({ name: `Shop ${n}`, ...d });
const jobs = () => t.app.get(JobsService);
const sql = (q: string, a: unknown[] = []) => t.app.get(DataSource).query(q, a);
/** A time today in India. */
const at = (hour: number) => new Date(`${day}T${String(hour).padStart(2, '0')}:05:00+05:30`);
const hook = async (path: string, body: object, secret: string, header: string, prefix = '') => {
  const raw = JSON.stringify(body);
  const url = `${(await t.app.getUrl()).replace('[::1]', 'localhost')}/api/khata/webhooks/${path}`;
  return (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', [header]: prefix + createHmac('sha256', secret).update(raw).digest('hex') }, body: raw })).status;
};

describe('scheduled reminders', () => {
  it('sends each one once, follows delivery, and leaves out people who should not get one', async () => {
    const s = await shop({ upiId: 'shop@okbank' });
    const add = async (name: string, mobile: string, d: object) => (await s.call('POST', '/parties', { type: 'CUSTOMER', name, mobile, openingPaise: 50000, dueDate: day, ...d })).body;
    const meena = await add('Meena', '9811100001', {});
    const failing = await add('Ravi', '9811100002', { dueDate: addDays(day, -7), openingPaise: 40000 });
    await add('Not due', '9811100003', { dueDate: addDays(day, 5) });
    await add('Asked not to', '9811100004', { autoRemind: false });
    await add('Paid', '9811100005', { openingPaise: 0 });
    expect((await s.call('PUT', '/reminders/rule', { enabled: true, onDue: true, repeatDays: 7, sendHour: 8 })).status).toBe(400);
    expect((await s.call('PUT', '/reminders/rule', { enabled: true, onDue: true, repeatDays: 7, sendHour: 10 })).body.sendsItself).toBe(true);
    await sql(`UPDATE khata.reminder_rules SET updated_at=now()-interval '2 days'`);
    await jobs().schedule(at(9));
    expect(await sql(`SELECT * FROM khata.jobs WHERE kind='remind'`)).toHaveLength(0);

    whatsapp = [200, 400];
    await Promise.all([jobs().schedule(at(10)), jobs().schedule(at(11))]);
    await Promise.all([jobs().drain(), jobs().drain()]);
    await jobs().schedule(at(12));
    await jobs().drain();
    const sent = seen.filter((x) => x.url.startsWith('/wa/')).map((x) => JSON.parse(x.body.toString()));
    expect(sent.map((x) => x.to).sort()).toEqual(['919811100001', '919811100002']);
    expect(sent.find((x) => x.to === '919811100001').template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(['Meena', '₹500', 'Shop 1']);

    const rows = await sql(`SELECT party_id, status, provider_id FROM khata.reminders WHERE business_id=$1`, [s.id]);
    const ok = rows.find((r: { status: string }) => r.status === 'SENT');
    expect(rows.map((r: { status: string }) => r.status).sort()).toEqual(['FAILED', 'SENT']);
    const news = (status: string) => ({ entry: [{ changes: [{ value: { statuses: [{ id: ok.provider_id, status }] } }] }] });
    expect(await hook('whatsapp', news('read'), 'wrong', 'x-hub-signature-256', 'sha256=')).toBe(401);
    expect(await hook('whatsapp', news('read'), 'wa-secret', 'x-hub-signature-256', 'sha256=')).toBe(200);
    await hook('whatsapp', news('delivered'), 'wa-secret', 'x-hub-signature-256', 'sha256=');
    const list = (await s.call('GET', '/reminders')).body;
    expect(list.map((r: { status: string }) => r.status)).toEqual(['FAILED', 'READ']);
    expect(list[0].url).toContain('wa.me');
    expect((await s.call('POST', `/reminders/${list[0].id}/opened`)).status).toBe(204);
    expect([meena.id, failing.id]).toContain(ok.party_id);
  });
  it('tries again when WhatsApp is down', async () => {
    const s = await shop();
    await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'A', mobile: '9811100009', openingPaise: 100, dueDate: day });
    await s.call('PUT', '/reminders/rule', { enabled: true, onDue: true, sendHour: 9 });
    await sql(`UPDATE khata.reminder_rules SET updated_at=now()-interval '2 days'`);
    whatsapp = [503];
    await jobs().schedule(at(9));
    await jobs().drain();
    const status = async () => (await s.call('GET', '/reminders')).body[0].status;
    expect(await status()).toBe('QUEUED');
    await sql(`UPDATE khata.jobs SET run_at=now() WHERE status='QUEUED'`);
    await jobs().drain();
    expect(await status()).toBe('SENT');
  });
  it('writes one summary at night', async () => {
    const s = await shop();
    await s.call('POST', '/bills', { type: 'SALE', billDate: day, paidPaise: 10000, mode: 'CASH', lines: [{ name: 'X', unit: 'pcs', qtyMilli: 1000, pricePaise: 10000 }] });
    await jobs().schedule(at(21));
    await jobs().schedule(at(22));
    await jobs().drain();
    const got = (await s.call('GET', '/notifications')).body.rows.filter((r: { kind: string }) => r.kind === 'SUMMARY');
    expect(got).toHaveLength(1);
    expect(got[0].title).toContain('sales ₹100');
  });
});

describe('customers', () => {
  it('gives points on sales, uses them once, and takes them back', async () => {
    const s = await shop();
    await s.call('PATCH', '', { loyaltyEarnPaise: 10000, loyaltyValuePaise: 100 });
    const p = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Meena', tags: ['Regular'] })).body;
    const bill = (await s.call('POST', '/bills', { type: 'SALE', partyId: p.id, billDate: day, lines: [{ name: 'X', unit: 'pcs', qtyMilli: 1000, pricePaise: 255000 }] })).body;
    const profile = async () => (await s.call('GET', `/parties/${p.id}/profile`)).body;
    expect(await profile()).toMatchObject({ points: 25, totalPaise: 255000, billCount: 1 });
    const clientId = randomUUID();
    const use = () => s.call('POST', `/parties/${p.id}/points`, { points: 20, clientId });
    await Promise.all([use(), use()]);
    expect(await profile()).toMatchObject({ points: 5, party: { balancePaise: 253000 } });
    expect((await s.call('POST', `/parties/${p.id}/points`, { points: 6 })).status).toBe(400);
    const e = (await s.call('GET', `/parties/${p.id}/entries`)).body.find((x: { source: string }) => x.source === 'LOYALTY');
    expect((await s.call('GET', '/reports/profit')).body.rows).toContainEqual({ line: 'Loyalty points used', amount: -2000 });
    await s.call('DELETE', `/entries/${e.id}`);
    expect(await profile()).toMatchObject({ points: 25 });
    await s.call('POST', `/bills/${bill.id}/cancel`);
    expect(await profile()).toMatchObject({ points: 0, party: { balancePaise: 0 } });
    const note = (await s.call('POST', `/parties/${p.id}/notes`, { text: 'Call about the order', followUpOn: day })).body;
    expect((await s.call('GET', '/follow-ups')).body).toMatchObject([{ id: note.id, partyName: 'Meena' }]);
    await s.call('PATCH', `/notes/${note.id}`, { done: true });
    expect((await s.call('GET', '/follow-ups')).body).toEqual([]);
    expect((await s.call('GET', '/tags')).body).toEqual(['Regular']);
  });
  it('works out how old the dues are, with payments settling the oldest first', async () => {
    const s = await shop();
    const p = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'A' })).body;
    const e = (kind: string, amountPaise: number, ago: number) => s.call('POST', `/parties/${p.id}/entries`, { kind, amountPaise, entryDate: addDays(day, -ago) });
    await e('GAVE', 10000, 100); await e('GAVE', 5000, 45); await e('GAVE', 2000, 1); await e('GOT', 11000, 0);
    const r = (await s.call('GET', '/insights')).body;
    expect(r.ageing.map((a: { amountPaise: number }) => a.amountPaise)).toEqual([2000, 4000, 0, 0]);
    expect(r.days).toHaveLength(30);
    expect((await s.call('GET', `/insights?from=${addDays(day, -300)}`)).status).toBe(200);
  });
});

describe('due dates written on bills', () => {
  it('makes the customer due until payments cover that bill, and reminds them', async () => {
    const s = await shop();
    const p = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Mala', mobile: '9811100077' })).body;
    const sell = async (pricePaise: number, ago: number, dueDate?: string) => (await s.call('POST', '/bills', { type: 'SALE', partyId: p.id, billDate: addDays(day, -ago), dueDate, paidPaise: 0, lines: [{ name: 'Soap', unit: 'pcs', qtyMilli: 1000, pricePaise, gstBps: 0 }] })).body;
    const due = async () => (await s.call('GET', `/parties/${p.id}`)).body.dueDate;
    await sell(10000, 20, addDays(day, -5));
    await sell(5000, 10, addDays(day, 5));
    expect(await due()).toBe(addDays(day, -5));
    expect((await s.call('GET', '/parties?type=CUSTOMER&filter=due')).body.rows).toHaveLength(1);
    expect((await s.call('GET', '/dashboard')).body.due[0]).toMatchObject({ name: 'Mala', dueDate: addDays(day, -5) });
    // Paying part of the oldest bill leaves it due; paying the rest moves on to the next one.
    const pay = async (amountPaise: number) => (await s.call('POST', `/parties/${p.id}/entries`, { kind: 'GOT', amountPaise, entryDate: day })).body;
    await pay(4000); expect(await due()).toBe(addDays(day, -5));
    const last = await pay(6000); expect(await due()).toBe(addDays(day, 5));
    expect((await s.call('GET', '/parties?type=CUSTOMER&filter=due')).body.rows).toHaveLength(0);
    // A date agreed with the customer wins, until a payment clears the khata.
    await s.call('PATCH', `/parties/${p.id}`, { dueDate: addDays(day, 2) }); expect(await due()).toBe(addDays(day, 2));
    expect((await s.call('DELETE', `/entries/${last.id}`)).status).toBeLessThan(300); expect(await due()).toBe(addDays(day, 2));
    await pay(11000); expect(await due()).toBeNull();
    // Moving the date on the bill itself moves it here too.
    const b = await sell(7000, 0, addDays(day, 3)); expect(await due()).toBe(addDays(day, 3));
    expect((await s.call('PUT', `/bills/${b.id}`, { type: 'SALE', partyId: p.id, billDate: day, dueDate: addDays(day, 9), lines: [{ name: 'Soap', unit: 'pcs', qtyMilli: 1000, pricePaise: 7000, gstBps: 0 }] })).status).toBe(200);
    expect(await due()).toBe(addDays(day, 9));
  });
});

describe('online shop', () => {
  it('takes an order at the shop\'s own prices and turns it into one bill', async () => {
    const s = await shop({ upiId: 'shop@okbank' });
    const i = (await s.call('POST', '/items', { name: 'Rice', unit: 'kg', salePricePaise: 5000, gstBps: 500, openingMilli: 10000, online: true })).body;
    const hidden = (await s.call('POST', '/items', { name: 'Hidden', salePricePaise: 1 })).body;
    const store = { slug: 'shop-rice', enabled: true, delivers: true, deliveryPaise: 3000, minOrderPaise: 10000 };
    expect((await t.http('GET', '/public/store/shop-rice')).status).toBe(404);
    expect((await s.call('PUT', '/store', { ...store, slug: 'Bad Slug' })).status).toBe(400);
    expect((await s.call('PUT', '/store', store)).status).toBe(200);
    expect((await (await shop()).call('PUT', '/store', store)).status).toBe(409);
    const page = (await t.http('GET', '/public/store/shop-rice')).body;
    expect(page.items).toMatchObject([{ name: 'Rice', pricePaise: 5250, left: 10000 }]);
    expect(JSON.stringify(page)).not.toMatch(/purchase|businessId/i);

    const order = (d: object = {}) => t.http('POST', '/public/store/shop-rice/orders', { clientId: randomUUID(), name: 'Buyer', mobile: '9822200001', address: '1 Main St', lines: [{ itemId: i.id, qtyMilli: 2000 }], ...d });
    expect((await order({ lines: [{ itemId: i.id, qtyMilli: 1000 }] })).body.message).toContain('smallest order');
    expect((await order({ lines: [{ itemId: hidden.id, qtyMilli: 1000 }] })).status).toBe(400);
    expect((await order({ lines: [{ itemId: i.id, qtyMilli: 11000 }] })).body.message).toContain('Only 10 kg');
    const clientId = randomUUID();
    const [a, b] = await Promise.all([order({ clientId }), order({ clientId })]);
    expect([a.status, a.body.number]).toEqual([201, b.body.number]);
    expect((await t.http('GET', `/public/orders/${a.body.trackToken}`)).body).toMatchObject({ status: 'NEW', totalPaise: 13500, upiUrl: null });

    const [o] = (await s.call('GET', '/orders')).body;
    const bills = await Promise.all([1, 2].map(() => s.call('POST', `/orders/${o.id}/bill`, { paid: false })));
    expect(bills.map((r) => r.status).sort()).toEqual([201, 400]);
    const bill = (await s.call('GET', `/bills/${bills.find((r) => r.status === 201)!.body.billId}`)).body;
    expect(bill).toMatchObject({ totalPaise: 13500, paidPaise: 0, partyName: 'Buyer' });
    expect((await s.call('GET', `/items/${i.id}`)).body.stockMilli).toBe(8000);
    const move = async (status: string) => (await s.call('PATCH', `/orders/${o.id}`, { status })).status;
    expect([await move('DONE'), await move('READY'), await move('REJECTED'), await move('DONE'), await move('READY')]).toEqual([400, 200, 400, 200, 400]);
  });
});

describe('plans', () => {
  it('starts a paid plan only on a signed message, once, and applies limits', async () => {
    const s = await shop();
    expect((await s.call('POST', '/plan/checkout', { plan: 'GROWTH' })).status).toBe(400); // no price set
    await sql(`UPDATE khata.plans SET price_paise=29900 WHERE code='GROWTH'`);
    await sql(`UPDATE khata.plans SET team_limit=1 WHERE code='STARTER'`);
    const member = () => s.call('POST', '/team', { mobile: '9833300001', name: 'Helper', role: 'STAFF' });
    expect((await member()).status).toBe(403);
    expect((await s.call('POST', '/plan/checkout', { plan: 'GROWTH' })).body.url).toContain('https://');
    const [{ provider_link_id: id }] = await sql(`SELECT provider_link_id FROM khata.subscription_payments WHERE business_id=$1`, [s.id]);
    const paid = (amount: number) => ({ event: 'payment_link.paid', payload: { payment_link: { entity: { id } }, payment: { entity: { id: 'pay_1', amount } } } });
    const plan = async () => (await s.call('GET', '/plan')).body;
    expect(await hook('razorpay', paid(29900), 'guess', 'x-razorpay-signature')).toBe(401);
    expect(await hook('razorpay', paid(100), 'rzp-secret', 'x-razorpay-signature')).toBe(200);
    expect((await plan()).current.code).toBe('STARTER');
    await Promise.all([1, 2].map(() => hook('razorpay', paid(29900), 'rzp-secret', 'x-razorpay-signature')));
    const now = await plan();
    expect([now.current.code, now.payments.length, now.payments[0].fromDate]).toEqual(['GROWTH', 1, day]);
    expect((await member()).status).toBe(201);
    // When it ends the shop keeps every record.
    await sql(`UPDATE khata.subscriptions SET paid_until=$1`, [addDays(day, -1)]);
    expect((await plan()).current.code).toBe('STARTER');
    for (const p of ['/parties', '/reports/balances?format=xlsx', '/team', '/activity']) expect((await s.call('GET', p)).status).toBe(200);
    expect((await s.call('POST', '/exports', { report: 'everything', format: 'xlsx' })).status).toBe(201);
    await sql(`UPDATE khata.plans SET team_limit=NULL, price_paise=NULL`);
  });
});

describe('file storage', () => {
  it('keeps photos in the bucket, not the database', async () => {
    const me = await t.login('9500000090');
    const s = await me.shop({ name: 'Files' });
    const f = new FormData();
    f.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2])]), 'a.png');
    const up = await fetch(`${(await t.app.getUrl()).replace('[::1]', 'localhost')}/api/khata/businesses/${s.id}/files`, { method: 'POST', headers: { Authorization: `Bearer ${me.token}` }, body: f });
    const { id } = (await up.json()) as { id: string };
    const [row] = await sql(`SELECT data, storage_key FROM khata.files WHERE id=$1`, [id]);
    expect(row.data).toBeNull();
    expect(bucket.has(`/s3/khata/${row.storage_key}`)).toBe(true);
    expect((await s.call('GET', `/files/${id}`)).buf).toHaveLength(6);
    expect((await t.http('GET', `/public/store/shop-rice/photo/${id}`)).status).toBe(404);
  });
});
