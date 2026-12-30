import { createHmac, randomUUID } from 'crypto';
import { createServer, IncomingMessage, Server } from 'http';
import { AddressInfo } from 'net';
import { DataSource } from 'typeorm';
import { todayIST } from '../../src/khata/common/util';
import { JobsService } from '../../src/khata/jobs.service';
import { KEPT, LEFT_OUT } from '../../src/khata/backup.service';
import { start } from './setup';

const day = todayIST();
let t: Awaited<ReturnType<typeof start>>, n = 0, razorpay: Server;
/** Stands in for Razorpay. */
const links = new Map<string, { id: string; amount: number; reference_id: string; status: string; payments: object[] }>();
let broken = false;
beforeAll(async () => {
  razorpay = createServer(async (req: IncomingMessage, res) => {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    const json = (code: number, o: object) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (Buffer.from(req.headers.authorization!.slice(6), 'base64').toString() !== 'rzp_test_abc123:right-secret') return json(401, {});
    if (broken) return json(400, {});
    const [, , id, what] = req.url!.split(/[/?]/);
    if (req.method === 'GET' && !links.has(id)) return json(id?.startsWith('count') ? 200 : 404, { payment_links: [] });
    if (req.method === 'GET') return json(200, links.get(id)!);
    if (what === 'cancel') { const l = links.get(id)!; if (l.status !== 'created') return json(400, {}); l.status = 'cancelled'; return json(200, l); }
    const b = JSON.parse(Buffer.concat(parts).toString()), l = { ...b, id: `plink_${links.size + 1}`, short_url: `https://rzp.example/${links.size + 1}`, status: 'created', payments: [] };
    links.set(l.id, l);
    json(200, l);
  }).listen(0);
  t = await start('outside', { KHATA_RAZORPAY_API_URL: `http://127.0.0.1:${(razorpay.address() as AddressInfo).port}`, KHATA_DATA_KEY: 'test-data-key' });
});
afterAll(async () => { await t.app.close(); razorpay.close(); });
const person = () => t.login(`93000000${String(++n).padStart(2, '0')}`);
const shop = async (d: object = {}) => { const u = await person(); return { ...(await u.shop({ name: `Shop ${n}`, ...d })), user: u }; };
type Shop = Awaited<ReturnType<typeof shop>>;
const sql = (q: string, a: unknown[] = []) => t.app.get(DataSource).query(q, a);
const ok = async (r: Promise<{ status: number; body: any }>) => { const x = await r; if (x.status >= 300) throw new Error(`${x.status} ${JSON.stringify(x.body)}`); return x.body; };
const party = (s: { call: Shop['call'] }, type: string, name: string, d: object = {}) => ok(s.call('POST', '/parties', { type, name, ...d }));
const item = (s: Shop, name: string, d: object = {}) => ok(s.call('POST', '/items', { name, unit: 'pcs', salePricePaise: 10000, purchasePricePaise: 6000, openingMilli: 100_000, ...d }));
const line = (i: { id: string; name: string }, qty: number, d: object = {}) => ({ itemId: i.id, name: i.name, unit: 'pcs', qtyMilli: qty * 1000, pricePaise: 10000, gstBps: 0, taxInclusive: false, ...d });
const bill = (s: Shop, partyId: string, lines: object[], d: object = {}) => ok(s.call('POST', '/bills', { type: 'SALE', partyId, billDate: day, lines, paidPaise: 0, ...d }));
const url = async (path: string) => `${(await t.app.getUrl()).replace('[::1]', 'localhost')}/api/khata${path}`;

describe('payment links', () => {
  const connect = async (s: Shop) => ok(s.call('PUT', '/gateway', { keyId: 'rzp_test_abc123', keySecret: 'right-secret' }));
  const tell = async (g: { hookPath: string; hookSecret: string }, body: object, secret = g.hookSecret) => {
    const raw = JSON.stringify(body);
    return (await fetch(await url(g.hookPath), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': createHmac('sha256', secret).update(raw).digest('hex') }, body: raw })).status;
  };
  const paid = (providerId: string, amount: number, id = `pay_${randomUUID()}`) => ({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: providerId } }, payment: { entity: { id, amount, currency: 'INR', status: 'captured' } } } });
  const provider = async (id: string) => (await sql(`SELECT provider_link_id FROM khata.payment_links WHERE id=$1`, [id]))[0].provider_link_id as string;

  it('checks the keys, keeps the secret encrypted, and never gives it back', async () => {
    const s = await shop();
    expect((await s.call('GET', '/gateway')).body).toEqual({ ready: false });
    expect((await s.call('PUT', '/gateway', { keyId: 'rzp_test_abc123', keySecret: 'wrong-secret' })).status).toBe(400);
    const g = await connect(s);
    expect([g.ready, g.test, g.keyId]).toEqual([true, true, 'rzp_test_abc123']);
    expect(JSON.stringify(g)).not.toContain('right-secret');
    const [row] = await sql(`SELECT * FROM khata.gateways WHERE business_id=$1`, [s.id]);
    expect(JSON.stringify(row)).not.toMatch(/right-secret/);
    expect(JSON.stringify(row)).not.toContain(g.hookSecret);
    // A copy in another shop's row cannot be opened.
    const other = await shop();
    await sql(`INSERT INTO khata.gateways (business_id, key_id, key_secret, hook_secret) VALUES ($1,$2,$3,$4)`, [other.id, row.key_id, row.key_secret, row.hook_secret]);
    expect((await other.call('GET', '/gateway')).status).toBe(503);
    // The team sees that it works, not the secret for messages.
    await ok(s.call('POST', '/team', { name: 'Kavin', mobile: '9300000090', role: 'MANAGER' }));
    const m = await t.login('9300000090');
    expect(Object.keys((await m.call('GET', `/businesses/${s.id}/gateway`)).body).sort()).toEqual(['heardAt', 'ready', 'test']);
    expect((await m.call('PUT', `/businesses/${s.id}/gateway`, { keyId: 'rzp_test_abc123', keySecret: 'right-secret' })).status).toBe(403);
  });

  it('records a payment only from a signed message, once, and on the bill', async () => {
    const s = await shop(), c = await party(s, 'CUSTOMER', 'Meena'), i = await item(s, 'Rice');
    const b = await bill(s, c.id, [line(i, 5)]);
    expect((await s.call('POST', '/payment-links', { billId: b.id, amountPaise: 50000 })).status).toBe(400);
    const g = await connect(s);
    expect((await s.call('POST', '/payment-links', { billId: b.id, amountPaise: 50001 })).status).toBe(400);
    expect((await s.call('POST', '/payment-links', { billId: b.id, partyId: c.id, amountPaise: 50000 })).status).toBe(400);
    const l = await ok(s.call('POST', '/payment-links', { billId: b.id, amountPaise: 50000 }));
    expect(l).toMatchObject({ status: 'OPEN', partyName: 'Meena', billNumber: b.number, amountPaise: 50000 });
    expect((await ok(s.call('POST', '/payment-links', { billId: b.id, amountPaise: 50000 }))).id).toBe(l.id);
    const news = paid(await provider(l.id), 50000);
    expect(await tell(g, news, 'guess')).toBe(401);
    expect(await tell({ ...g, hookPath: `/webhooks/razorpay/${'0'.repeat(36)}` }, news)).toBe(401);
    const notYet = { ...news, payload: { ...news.payload, payment: { entity: { ...news.payload.payment.entity, status: 'authorized' } } } };
    expect(await tell(g, notYet)).toBe(200);
    expect((await ok(s.call('GET', `/bills/${b.id}`))).paidPaise).toBe(0);
    expect(await Promise.all([tell(g, news), tell(g, news), tell(g, news)])).toEqual([200, 200, 200]);
    const after = await ok(s.call('GET', `/bills/${b.id}`));
    expect([after.paidPaise, after.payments.length, after.payments[0].mode]).toEqual([50000, 1, 'ONLINE']);
    expect((await ok(s.call('GET', `/parties/${c.id}`))).balancePaise).toBe(0);
    expect((await ok(s.call('GET', `/payment-links?billId=${b.id}`)))[0].status).toBe('PAID');
    expect((await ok(s.call('GET', '/activity'))).some((a: { summary: string }) => a.summary === `Payment ₹500 on ${b.number} (through payment link)`)).toBe(true);
    expect((await ok(s.call('GET', '/gateway'))).heardAt).toBeTruthy();
  });

  it('keeps payments that do not fit for a person to look at', async () => {
    const s = await shop(), c = await party(s, 'CUSTOMER', 'Ravi', { openingPaise: 90000 }), i = await item(s, 'Rice'), g = await connect(s);
    const b = await bill(s, c.id, [line(i, 2)]);
    const onBill = await ok(s.call('POST', '/payment-links', { billId: b.id, amountPaise: 20000 }));
    const plain = await ok(s.call('POST', '/payment-links', { partyId: c.id, amountPaise: 30000 }));
    const dropped = await ok(s.call('POST', '/payment-links', { partyId: c.id, amountPaise: 10000 }));
    // Paid in cash before the link was used.
    await ok(s.call('POST', `/bills/${b.id}/payments`, { amountPaise: 15000, mode: 'CASH', entryDate: day }));
    await tell(g, paid(await provider(onBill.id), 20000));
    await tell(g, paid(await provider(plain.id), 100));
    await ok(s.call('POST', `/payment-links/${dropped.id}/cancel`));
    await tell(g, paid(await provider(dropped.id), 10000));
    const open = await ok(s.call('GET', '/payment-links?status=CHECK'));
    expect(open.map((x: { problem: string }) => x.problem).sort()).toEqual(['It was paid after the link was cancelled.', 'Only ₹50 is left to pay.', 'The link was for ₹300.']);
    expect((await ok(s.call('GET', '/dashboard'))).attention.paymentCheckCount).toBe(3);
    const balance = async () => (await ok(s.call('GET', `/parties/${c.id}`))).balancePaise;
    expect(await balance()).toBe(95000);
    const settle = (id: string, as: string) => s.call('POST', `/payment-links/${id}/settle`, { as });
    expect((await Promise.all([settle(onBill.id, 'KHATA'), settle(onBill.id, 'KHATA')])).map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await balance()).toBe(75000);
    expect((await ok(settle(plain.id, 'IGNORE'))).status).toBe('SETTLED');
    expect(await balance()).toBe(75000);
  });

  it('can ask Razorpay itself, and leaves no half-made link behind', async () => {
    const s = await shop(), c = await party(s, 'CUSTOMER', 'Meena', { openingPaise: 5000 });
    await connect(s);
    const l = await ok(s.call('POST', '/payment-links', { partyId: c.id, amountPaise: 5000 })), id = await provider(l.id);
    expect((await ok(s.call('POST', `/payment-links/${l.id}/check`))).status).toBe('OPEN');
    Object.assign(links.get(id)!, { status: 'paid', payments: [{ payment_id: 'pay_asked', amount: 5000, status: 'captured' }] });
    // Too late to cancel: it was just paid, so the payment is recorded.
    expect((await ok(s.call('POST', `/payment-links/${l.id}/cancel`))).status).toBe('PAID');
    expect((await ok(s.call('GET', `/parties/${c.id}`))).balancePaise).toBe(0);
    broken = true;
    expect((await s.call('POST', '/payment-links', { partyId: c.id, amountPaise: 700, clientId: randomUUID() })).status).toBe(503);
    broken = false;
    expect(await ok(s.call('GET', '/payment-links'))).toHaveLength(1);
    await ok(s.call('DELETE', '/gateway'));
    expect((await s.call('POST', '/payment-links', { partyId: c.id, amountPaise: 700 })).status).toBe(400);
    const other = await shop();
    expect((await other.call('POST', `/payment-links/${l.id}/check`)).status).toBe(404);
  });
});

describe('keys for other software', () => {
  const v1 = (key: string) => (method: string, path: string, body?: unknown) => t.http(method, `/v1${path}`, body, key);
  it('a key is shown once, reads its own shop only, and can be removed', async () => {
    const s = await shop({ gstin: '33AAAAA0000A1Z5' }), c = await party(s, 'CUSTOMER', 'Meena', { openingPaise: 5000 }), i = await item(s, 'Rice', { barcode: '8901' });
    const made = await ok(s.call('POST', '/api-keys', { name: 'Tally', canWrite: false }));
    expect(made.key).toMatch(/^khata_[\w-]{43}$/);
    const list = await ok(s.call('GET', '/api-keys'));
    expect([list[0].ending, JSON.stringify(list).includes(made.key)]).toEqual([made.key.slice(-4), false]);
    expect(JSON.stringify(await sql(`SELECT * FROM khata.api_keys`))).not.toContain(made.key);
    const api = v1(made.key);
    expect((await api('GET', '/shop')).body.name).toBe(`Shop ${n}`);
    const got = (await api('GET', '/customers')).body.rows[0];
    expect([got.name, got.balancePaise]).toEqual(['Meena', 5000]);
    // Private links and buying prices stay inside.
    const text = JSON.stringify([got, (await api('GET', `/customers/${c.id}`)).body, (await api('GET', '/items')).body, (await api('GET', `/items/${i.id}`)).body]);
    expect(text).not.toMatch(/share|purchase|cost|businessId/i);
    for (const [m, p] of [['POST', '/customers'], ['POST', '/bills'], ['POST', `/customers/${c.id}/entries`]]) expect((await api(m, p, {})).status).toBe(403);
    // It opens nothing else, and a login does not open it.
    expect((await t.http('GET', `/businesses/${s.id}/parties`, undefined, made.key)).status).toBe(401);
    expect((await v1(s.user.token)('GET', '/shop')).status).toBe(401);
    const other = await shop(), theirs = await party(other, 'CUSTOMER', 'X');
    expect((await api('GET', `/customers/${theirs.id}`)).status).toBe(404);
    expect((await ok(s.call('GET', '/api-keys')))[0].lastUsedAt).toBeTruthy();
    await ok(s.call('DELETE', `/api-keys/${list[0].id}`));
    expect((await api('GET', '/shop')).status).toBe(401);
  });
  it('a key that can add works like a helper: once per clientId, within the limits, and named in the activity', async () => {
    const s = await shop(), i = await item(s, 'Rice'), { key } = await ok(s.call('POST', '/api-keys', { name: 'Billing app', canWrite: true })), api = v1(key);
    const c = await ok(api('POST', '/customers', { type: 'CUSTOMER', name: 'Ravi', mobile: '9811111111' }));
    const clientId = randomUUID(), body = { clientId, type: 'SALE', partyId: c.id, billDate: day, lines: [line(i, 3)] };
    const [a, b] = await Promise.all([api('POST', '/bills', body), api('POST', '/bills', body)]);
    expect([a.status, b.status, a.body.id === b.body.id, a.body.totalPaise]).toEqual([201, 201, true, 30000]);
    expect((await ok(api('POST', `/bills/${a.body.id}/payments`, { amountPaise: 10000, mode: 'CASH', entryDate: day }))).paidPaise).toBe(10000);
    const e = await ok(api('POST', `/customers/${c.id}/entries`, { kind: 'GOT', amountPaise: 5000, entryDate: day, mode: 'CASH' }));
    expect(e.balancePaise).toBe(15000);
    expect((await ok(api('GET', `/customers/${c.id}/entries`))).rows[0].amountPaise).toBe(5000);
    expect((await ok(s.call('GET', '/activity'))).filter((x: { summary: string }) => x.summary.endsWith('(through Billing app)'))).toHaveLength(4);
    await ok(s.call('PATCH', '', { approveDiscountBps: 500 }));
    expect((await api('POST', '/bills', { type: 'SALE', partyId: c.id, billDate: day, lines: [line(i, 1, { discountPaise: 5000 })] })).body.code).toBe('APPROVAL');
    await ok(s.call('POST', '/team', { name: 'Kavin', mobile: '9300000091', role: 'MANAGER' }));
    expect((await (await t.login('9300000091')).call('GET', `/businesses/${s.id}/api-keys`)).status).toBe(403);
    await sql(`UPDATE khata.plans SET api=false`);
    expect((await api('GET', '/shop')).status).toBe(403);
    await sql(`UPDATE khata.plans SET api=true`);
  });
});

describe('backup of one shop', () => {
  const back = async (token: string, data: Buffer) => {
    const f = new FormData();
    f.append('file', new Blob([new Uint8Array(data)]), 'shop.khata');
    const r = await fetch(await url('/businesses/restore'), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: f });
    return { status: r.status, body: await r.json() };
  };
  const make = async (s: Shop) => {
    const e = await ok(s.call('POST', '/exports', { report: 'backup' }));
    await t.app.get(JobsService).drain();
    const f = await s.call('GET', `/exports/${e.id}/file`);
    expect(f.status).toBe(200);
    return { id: e.id, data: f.buf };
  };
  it('every table is either kept or left out on purpose', async () => {
    const all = (await sql(`SELECT table_name FROM information_schema.tables WHERE table_schema='khata' AND table_type='BASE TABLE'`)).map((r: { table_name: string }) => r.table_name).sort();
    expect([...KEPT.map((k) => k.table), ...Object.keys(LEFT_OUT)].sort()).toEqual(all);
    const cols: { table_name: string; column_name: string }[] = await sql(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='khata' AND (column_name ~ '(token|secret|hash|pin|provider)' OR column_name LIKE '%file_id')`);
    expect(cols.filter((c) => { const k = KEPT.find((x) => x.table === c.table_name); return k && !k.skip?.includes(c.column_name); })).toEqual([]);
  });
  it('brings back the same books in a new shop, with nothing shared between the two', async () => {
    const s = await shop({ gstin: '33AAAAA0000A1Z5' }), c = await party(s, 'CUSTOMER', 'மீனா', { mobile: '9811111111', openingPaise: 12345 }), sup = await party(s, 'SUPPLIER', 'Anand');
    const i = await item(s, 'Rice', { online: true }), store = await ok(s.call('POST', '/locations', { name: 'Godown' }));
    const batch = await item(s, 'Milk', { trackBatches: true, openingMilli: 0 });
    await ok(s.call('POST', '/bills', { type: 'PURCHASE', partyId: sup.id, billDate: day, lines: [line(batch, 10, { batchNo: 'B1', expiryDate: '2027-06-30' }), line(i, 5)], locationId: store.id }));
    const b = await bill(s, c.id, [line(i, 3, { gstBps: 500 })], { paidPaise: 5000, mode: 'CASH', dueDate: day });
    const gone = await bill(s, c.id, [line(i, 7)]);
    await ok(s.call('POST', `/bills/${gone.id}/cancel`));
    const e = await ok(s.call('POST', `/parties/${c.id}/entries`, { kind: 'GOT', amountPaise: 700, entryDate: day, mode: 'ONLINE' }));
    await ok(s.call('PATCH', `/entries/${e.id}`, { kind: 'GOT', amountPaise: 800, entryDate: day, mode: 'ONLINE' }));
    await ok(s.call('PATCH', `/parties/${c.id}/link`, { pin: '4821' }));
    await ok(s.call('PUT', '/reminders/rule', { enabled: true, onDue: true, repeatDays: 7, sendHour: 10 }));
    await ok(s.call('POST', '/upcoming/repeats', { category: 'Rent', amountPaise: 100, mode: 'CASH', nextOn: day, auto: true }));
    await ok(s.call('POST', '/upcoming/payments', { partyId: sup.id, parts: [{ dueOn: day, amountPaise: 100 }] }));
    const emp = await ok(s.call('POST', '/staff', { name: 'Kavin', salaryType: 'MONTHLY', salaryPaise: 1500000, joinedOn: day }));
    await ok(s.call('POST', `/staff/${emp.id}/payments`, { kind: 'ADVANCE', amountPaise: 1000, mode: 'CASH', payDate: day }));

    const { id, data } = await make(s);
    expect(data.toString('latin1')).not.toContain('Rice');
    const r = await back(s.user.token, data);
    expect([r.status, r.body.parties, r.body.items, r.body.bills]).toEqual([201, 2, 2, 3]);
    expect(r.body.name).toMatch(/^Shop \d+ \(backup of /);
    const copy = { call: (m: string, p: string, body?: unknown) => s.user.call(m, `/businesses/${r.body.id}${p}`, body) };

    // Every report says the same in both shops.
    for (const key of ['sales', 'purchases', 'profit', 'cashbook', 'balances', 'stock', 'month', 'staff']) {
      const [x, y] = await Promise.all([s, copy].map((z) => ok(z.call('GET', `/reports/${key}?from=2020-01-01&to=${day}`))));
      expect({ key, rows: y.rows, summary: y.summary }).toEqual({ key, rows: x.rows, summary: x.summary });
    }
    const cc = (await ok(copy.call('GET', '/parties?q=9811111111'))).rows[0], old = await ok(s.call('GET', `/parties/${c.id}`));
    expect([cc.name, cc.balancePaise, cc.dueDate, cc.lastEntryAt]).toEqual(['மீனா', old.balancePaise, old.dueDate, old.lastEntryAt]);
    expect([cc.id !== c.id, cc.shareToken !== old.shareToken, cc.shareHasPin]).toEqual([true, true, false]);
    // Balances keep following new entries, and the old shop does not feel them.
    await ok(copy.call('POST', `/parties/${cc.id}/entries`, { kind: 'GAVE', amountPaise: 100, entryDate: day }));
    expect([(await ok(copy.call('GET', `/parties/${cc.id}`))).balancePaise, (await ok(s.call('GET', `/parties/${c.id}`))).balancePaise]).toEqual([old.balancePaise + 100, old.balancePaise]);
    const nb = (await ok(copy.call('GET', '/bills?type=SALE&status=unpaid'))).rows[0];
    expect((await ok(copy.call('POST', `/bills/${nb.id}/cancel`))).cancelledAt).toBeTruthy();
    const rice = (await ok(copy.call('GET', '/items?q=Rice')))[0];
    expect(rice.stockMilli).toBe((await ok(s.call('GET', `/items/${i.id}`))).stockMilli + 3000);
    const next = await ok(copy.call('POST', '/bills', { type: 'SALE', partyId: cc.id, billDate: day, lines: [line(rice, 1)] }));
    expect(next.number).not.toBe(b.number);
    // Nothing acts by itself.
    expect((await ok(copy.call('GET', '/reminders/rule'))).enabled).toBe(false);
    expect((await ok(copy.call('GET', '/upcoming'))).repeats[0].auto).toBe(false);
    const ids = await sql(`SELECT count(*)::int AS n FROM khata.bill_lines a JOIN khata.bills b ON b.id=a.bill_id WHERE a.business_id<>b.business_id`);
    expect(ids[0].n).toBe(0);

    // Someone else, a changed file, and other files are refused.
    const thief = await person();
    expect((await back(thief.token, data)).body.message).toContain('made with another login');
    const bad = Buffer.from(data); bad[bad.length - 20] ^= 1;
    expect((await back(s.user.token, bad)).status).toBe(400);
    expect((await back(s.user.token, data.subarray(0, 40))).status).toBe(400);
    expect((await back(s.user.token, Buffer.from('PK\x03\x04 not ours'))).status).toBe(400);
    expect((await t.http('POST', '/businesses/restore')).status).toBe(401);
    // Only the owner may make one or fetch it.
    await ok(s.call('POST', '/team', { name: 'M', mobile: '9300000092', role: 'MANAGER' }));
    const m = await t.login('9300000092');
    expect((await m.call('POST', `/businesses/${s.id}/exports`, { report: 'backup' })).status).toBe(403);
    expect((await m.call('GET', `/businesses/${s.id}/exports/${id}/file`)).status).toBe(404);
    expect((await m.call('GET', `/businesses/${s.id}/exports`)).body).toEqual([]);
  });
  it('takes everything back when the books do not add up', async () => {
    const s = await shop(), c = await party(s, 'CUSTOMER', 'Meena', { openingPaise: 500 });
    await sql(`UPDATE khata.parties SET balance_paise=400 WHERE id=$1`, [c.id]);
    const { data } = await make(s);
    expect((await back(s.user.token, data)).status).toBe(500);
    expect(await sql(`SELECT count(*)::int AS n FROM khata.businesses WHERE owner_id=(SELECT owner_id FROM khata.businesses WHERE id=$1)`, [s.id])).toEqual([{ n: 1 }]);
  });
});
