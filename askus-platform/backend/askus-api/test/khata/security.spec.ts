import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { createHmac } from 'crypto';
import { Client } from 'pg';
import { start } from './setup';

let t: Awaited<ReturnType<typeof start>>, pg: Client;
let owner: Awaited<ReturnType<typeof t.login>>, staff: typeof owner, stranger: typeof owner;
let shop: { id: string; call: (m: string, p: string, b?: unknown) => ReturnType<typeof t.http> };
beforeAll(async () => {
  t = await start('security', { KHATA_SHOP_FILES_MB: '1', KHATA_RAZORPAY_WEBHOOK_SECRET: 'hook' });
  pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  [owner, staff, stranger] = await Promise.all(['9000000001', '9000000002', '9000000003'].map((m) => t.login(m)));
  shop = await owner.shop({ name: 'Guarded' });
  await shop.call('POST', '/team', { name: 'Kavin', mobile: '9000000002', role: 'STAFF' });
});
afterAll(async () => { await pg.end(); await t.app.close(); });

/** Every route the API has, from its own description, with ids that lead nowhere. */
function routes() {
  const doc = SwaggerModule.createDocument(t.app, new DocumentBuilder().build());
  return Object.entries(doc.paths).filter(([path]) => path.startsWith('/api/khata/')).flatMap(([path, ops]) => Object.keys(ops).map((m) => ({ method: m.toUpperCase(), path: path.replace(/^\/api\/khata/, '') })));
}
const fill = (path: string, bid: string) => path.replace('{bid}', bid).replace('{day}', '2026-01-01').replace('{key}', 'sales').replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000000');

describe('who gets in', () => {
  it('every route needs a login, except the ones meant for everyone', async () => {
    const open = routes().filter((r) => !/^\/(public|auth\/(options|request-otp|verify-otp|refresh|logout)|health)/.test(r.path));
    expect(open.length).toBeGreaterThan(130);
    const bad: string[] = [];
    for (const r of open) { const { status } = await t.http(r.method, fill(r.path, shop.id), r.method === 'GET' ? undefined : {}); if (status !== 401) bad.push(`${r.method} ${r.path} ${status}`); }
    expect(bad).toEqual([]);
  });
  it('a person from another shop gets nothing from any route', async () => {
    const mine = routes().filter((r) => r.path.includes('{bid}')), bad: string[] = [];
    for (const r of mine) { const { status } = await stranger.call(r.method, fill(r.path, shop.id), r.method === 'GET' ? undefined : {}); if (status !== 404) bad.push(`${r.method} ${r.path} ${status}`); }
    expect(bad).toEqual([]);
  });
  it('a helper without permissions reaches only the daily work', async () => {
    const allowed: string[] = [];
    for (const r of routes().filter((x) => x.path.includes('{bid}'))) { const { status } = await staff.call(r.method, fill(r.path, shop.id), r.method === 'GET' ? undefined : {}); if (status !== 403) allowed.push(`${r.method} ${r.path.replace('/businesses/{bid}', '')}`); }
    expect(allowed.sort()).toMatchSnapshot();
  });
  it('support pages are closed to everyone else', async () => expect((await owner.call('GET', '/support/tickets')).status).toBe(403));
  it('a made-up or altered token is refused', async () => {
    const [h, p] = owner.token.split('.'), body = JSON.parse(Buffer.from(p, 'base64url').toString());
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${p}.`;
    const other = Buffer.from(JSON.stringify({ ...body, sub: '00000000-0000-4000-8000-000000000000' })).toString('base64url');
    const guessed = `${h}.${p}.${createHmac('sha256', 'guess').update(`${h}.${p}`).digest('base64url')}`;
    for (const bad of [none, guessed, `${h}.${other}.${owner.token.split('.')[2]}`, 'x']) expect((await t.http('GET', '/auth/me', undefined, bad)).status).toBe(401);
  });
  it('a device that was logged out is refused at once, inside and outside a shop', async () => {
    const lost = await t.login('9000000001');
    expect((await lost.call('GET', '/auth/me')).status).toBe(200);
    const id = (await lost.call('GET', '/auth/sessions')).body.find((d: { current: boolean }) => d.current).id;
    expect((await owner.call('DELETE', `/auth/sessions/${id}`)).status).toBe(204);
    for (const path of ['/auth/me', '/auth/sessions', '/businesses', `/businesses/${shop.id}/parties`]) expect((await lost.call('GET', path)).status).toBe(401);
    expect((await t.http('POST', '/auth/refresh', { refreshToken: lost.refreshToken })).status).toBe(401);
  });
  it('a disabled person is refused at once', async () => {
    const gone = await t.login('9000000009');
    await pg.query(`UPDATE identity.users SET is_active=false WHERE mobile='+919000000009'`);
    expect((await gone.call('GET', '/businesses')).status).toBe(401);
  });
});

describe('guessing and flooding', () => {
  it('ten wrong PINs lock a statement link, even when all are sent together', async () => {
    const p = (await shop.call('POST', '/parties', { type: 'CUSTOMER', name: 'Meena' })).body;
    await shop.call('PATCH', `/parties/${p.id}/link`, { pin: '4821' });
    const { shareToken } = (await shop.call('GET', `/parties/${p.id}`)).body;
    const tries = await Promise.all(Array.from({ length: 40 }, (_, i) => t.http('POST', `/public/statement/${shareToken}`, { pin: String(1000 + i) })));
    expect(tries.filter((r) => r.body.message === 'That PIN is not right')).toHaveLength(10);
    expect((await t.http('POST', `/public/statement/${shareToken}`, { pin: '4821' })).status).toBe(403);
  });
  it('five wrong login codes use up a code', async () => {
    await t.http('POST', '/auth/request-otp', { mobile: '9000000005' });
    const tries = await Promise.all(Array.from({ length: 12 }, () => t.http('POST', '/auth/verify-otp', { mobile: '9000000005', code: '000000' })));
    expect(tries.every((r) => r.status === 401)).toBe(true);
    expect((await t.http('POST', '/auth/verify-otp', { mobile: '9000000005', code: '123456' })).status).toBe(401);
  });
  it('login codes are never kept as text', async () => {
    const { rows } = await pg.query(`SELECT code_hash FROM identity.otp_codes`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.code_hash))).toBe(true);
  });
  it('a shop cannot fill the storage', async () => {
    const send = async (mb: number) => {
      const f = new FormData();
      f.append('file', new Blob([Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(mb * 1024 * 1024)])]), 'a.jpg');
      return (await fetch(`${await t.app.getUrl()}/api/khata/businesses/${shop.id}/files`.replace('[::1]', 'localhost'), { method: 'POST', headers: { Authorization: `Bearer ${owner.token}` }, body: f })).status;
    };
    expect(await send(0.7)).toBe(201);
    expect(await send(0.7)).toBe(400);
    expect(await send(3.5)).toBe(413);
  });
  it('files that are not pictures or PDFs are refused, whatever they are called', async () => {
    const f = new FormData();
    f.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'a.png');
    expect((await fetch(`${await t.app.getUrl()}/api/khata/businesses/${shop.id}/files`.replace('[::1]', 'localhost'), { method: 'POST', headers: { Authorization: `Bearer ${owner.token}` }, body: f })).status).toBe(400);
  });
  const cell = (text: string, i: number) => ({ text, x: (i % 30) * 40, y: Math.floor(i / 30) * 20, w: 38, h: 18 });
  it('a huge request is refused at once, with or without a login', async () => {
    const lines = Array.from({ length: 100_000 }, () => ({})), at = Date.now();
    for (const path of ['/bills', '/roles', '/reminders', '/bills/read', '/parties/import']) expect((await shop.call('POST', path, { lines })).status).toBe(413);
    expect((await t.http('POST', '/public/store/any/orders', { lines: lines.slice(0, 1000) })).status).toBe(413);
    expect((await t.http('POST', '/auth/request-otp', { mobile: lines })).status).toBe(413);
    expect(Date.now() - at).toBeLessThan(4000);
  });
  it('refuses far more text than a bill can have', async () => {
    const r = await shop.call('POST', '/bills/read', { cells: Array.from({ length: 200 }, (_, i) => cell('9'.repeat(300), i)) });
    expect([r.status, r.body.message]).toEqual([400, 'There is too much text for one bill. Take a photo of one page at a time.']);
  });
});

describe('payments', () => {
  const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'x' } }, payment: { entity: { id: 'y', amount: 1 } } } });
  const send = async (signature?: string) => (await fetch(`${await t.app.getUrl()}/api/khata/webhooks/razorpay`.replace('[::1]', 'localhost'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...(signature ? { 'x-razorpay-signature': signature } : {}) }, body })).status;
  it('only believes a message with the right signature', async () => {
    expect(await send()).toBe(401);
    expect(await send(createHmac('sha256', 'wrong').update(body).digest('hex'))).toBe(401);
    expect(await send(createHmac('sha256', 'hook').update(body).digest('hex'))).toBe(200);
  });
});

describe('the database guards the shops too', () => {
  it('every table with shop data hides the other shops', async () => {
    const { rows } = await pg.query(`SELECT c.relname FROM pg_class c WHERE c.relnamespace='khata'::regnamespace AND c.relkind='r' AND NOT (c.relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid))`);
    expect(rows.map((r) => r.relname)).toEqual(['plans']);
  });
  it('a request cannot erase entries, rewrite history or read login codes', async () => {
    await pg.query(`BEGIN; SET LOCAL ROLE khata_shop; SET LOCAL app.shop='${shop.id}'`);
    for (const sql of ['DELETE FROM khata.ledger_entries', 'DELETE FROM khata.bills', 'DELETE FROM khata.activity', `UPDATE khata.activity SET summary='x'`, `UPDATE khata.subscription_payments SET paid_at=now()`, `INSERT INTO khata.subscriptions (business_id, plan_code, paid_until) VALUES ('${shop.id}','PRO','2099-01-01')`, 'SELECT * FROM identity.otp_codes', 'SELECT * FROM identity.sessions', 'SELECT * FROM identity.push_devices']) {
      await pg.query('SAVEPOINT s');
      await expect(pg.query(sql)).rejects.toThrow(/permission denied/);
      await pg.query('ROLLBACK TO s');
    }
    expect((await pg.query('SELECT id FROM khata.businesses')).rows.map((r) => r.id)).toEqual([shop.id]);
    await pg.query('ROLLBACK');
  });
});
