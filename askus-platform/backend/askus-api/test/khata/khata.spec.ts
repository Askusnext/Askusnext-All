import { randomUUID } from 'crypto';
import { todayIST } from '../../src/khata/common/util';
import { start } from './setup';

let t: Awaited<ReturnType<typeof start>>;
const day = todayIST();
beforeAll(async () => { t = await start('khata'); });
afterAll(() => t.app.close());

describe('login', () => {
  it('rejects bad numbers and wrong codes, and locks a code after five guesses', async () => {
    expect((await t.http('POST', '/auth/request-otp', { mobile: '12345' })).status).toBe(400);
    await t.http('POST', '/auth/request-otp', { mobile: '9000000001' });
    for (let i = 0; i < 5; i++) expect((await t.http('POST', '/auth/verify-otp', { mobile: '9000000001', code: '000000' })).status).toBe(401);
    expect((await t.http('POST', '/auth/verify-otp', { mobile: '9000000001', code: '123456' })).status).toBe(401);
  });
  it('uses a code only once', async () => {
    await t.http('POST', '/auth/request-otp', { mobile: '9000000002' });
    const v = () => t.http('POST', '/auth/verify-otp', { mobile: '+91 90000 00002', code: '123456' });
    expect((await v()).status).toBe(200);
    expect((await v()).status).toBe(401);
  });
  it('rotates refresh tokens, tolerates two tabs, and stops after logout', async () => {
    const u = await t.login('9000000003');
    const r = () => t.http('POST', '/auth/refresh', { refreshToken: u.refreshToken });
    const [a, b] = await Promise.all([r(), r()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await t.http('POST', '/auth/logout', { refreshToken: a.body.refreshToken })).status).toBe(204);
    expect((await t.http('POST', '/auth/refresh', { refreshToken: b.body.refreshToken })).status).toBe(401);
    expect((await r()).status).toBe(401);
  });
  it('needs a token', async () => { expect((await t.http('GET', '/businesses')).status).toBe(401); });
});

describe('ledger', () => {
  it('keeps balances, edits, deletes and the cashbook in step', async () => {
    const s = await (await t.login('9100000001')).shop({ name: 'Ravi Stores', upiId: 'ravi@okbank' });
    const p = (await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Meena', mobile: '98765 43210', openingPaise: 50000 })).body;
    expect(p.balancePaise).toBe(50000);
    const clientId = randomUUID();
    const gave = { clientId, kind: 'GAVE', amountPaise: 12345, entryDate: day };
    const [e1, e2] = await Promise.all([s.call('POST', `/parties/${p.id}/entries`, gave), s.call('POST', `/parties/${p.id}/entries`, gave)]);
    expect(e1.body.id).toBe(e2.body.id);
    const got = (await s.call('POST', `/parties/${p.id}/entries`, { kind: 'GOT', amountPaise: 20000, entryDate: day, mode: 'CASH' })).body;
    expect(got.partyBalancePaise).toBe(42345);
    expect((await s.call('GET', '/cash')).body.cashInHandPaise).toBe(20000);

    const edited = (await s.call('PATCH', `/entries/${got.id}`, { kind: 'GOT', amountPaise: 30000, entryDate: day, mode: 'ONLINE' })).body;
    expect((await s.call('GET', '/cash')).body).toMatchObject({ cashInHandPaise: 0, onlineBalancePaise: 30000 });
    const list = (await s.call('GET', `/parties/${p.id}/entries`)).body;
    expect(list.map((e: { balancePaise: number }) => e.balancePaise)).toEqual([32345, 62345, 50000]);
    expect((await s.call('DELETE', `/entries/${edited.id}`)).status).toBe(204);
    expect((await s.call('DELETE', `/entries/${edited.id}`)).status).toBe(404);
    expect((await s.call('GET', `/parties/${p.id}`)).body.balancePaise).toBe(62345);

    expect((await s.call('POST', '/parties', { type: 'CUSTOMER', name: 'Copy', mobile: '9876543210' })).status).toBe(409);
    for (const bad of [{ amountPaise: 0 }, { amountPaise: -5 }, { amountPaise: 1.5 }, { entryDate: '2026-02-30' }, { kind: 'TOOK' }, { businessId: 'x' }]) {
      expect((await s.call('POST', `/parties/${p.id}/entries`, { ...gave, clientId: undefined, ...bad })).status).toBe(400);
    }

    const [rem] = (await s.call('POST', '/reminders', { partyIds: [p.id], channel: 'WHATSAPP' })).body;
    expect(rem.url).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    const token = /t=([0-9a-f]+)/.exec(rem.message)![1];
    const pub = await t.http('GET', `/public/statement/${token}`);
    expect(pub.body).toMatchObject({ name: 'Meena', balancePaise: 62345 });
    expect(pub.body.upiUrl).toContain('am=623.45');
    await s.call('POST', `/parties/${p.id}/reset-link`);
    expect((await t.http('GET', `/public/statement/${token}`)).status).toBe(404);
  });

  it('imports contacts and reports duplicates', async () => {
    const s = await (await t.login('9100000002')).shop({ name: 'Import' });
    const rows = [{ type: 'CUSTOMER', name: 'A', mobile: '9811111111', openingPaise: 100 }, { type: 'CUSTOMER', name: 'B', mobile: '9811111111' }, { type: 'SUPPLIER', name: 'C', openingPaise: -500 }];
    const r = (await s.call('POST', '/parties/import', { rows })).body;
    expect(r.added).toBe(2);
    expect(r.skipped).toHaveLength(1);
    expect((await s.call('GET', '/parties')).body).toMatchObject({ getPaise: 100, givePaise: 500 });
  });
});

describe('separation between shops', () => {
  it('never shows or changes another shop, and applies roles at once', async () => {
    const a = await (await t.login('9200000001')).shop({ name: 'A' });
    const b = await (await t.login('9200000002')).shop({ name: 'B' });
    const p = (await a.call('POST', '/parties', { type: 'CUSTOMER', name: 'Secret' })).body;
    const e = (await a.call('POST', `/parties/${p.id}/entries`, { kind: 'GAVE', amountPaise: 100, entryDate: day })).body;
    // B's own shop id with A's record ids.
    for (const [m, path, body] of [
      ['GET', `/parties/${p.id}`], ['PATCH', `/parties/${p.id}`, { name: 'x' }], ['DELETE', `/parties/${p.id}`], ['DELETE', `/entries/${e.id}`],
      ['POST', `/parties/${p.id}/entries`, { kind: 'GOT', amountPaise: 1, entryDate: day }], ['GET', `/statement/${p.id}`], ['POST', `/parties/${p.id}/reset-link`],
    ] as [string, string, object?][]) expect((await b.call(m, path, body)).status).toBe(404);
    // B's login with A's shop id.
    const stranger = await t.login('9200000003');
    expect((await stranger.call('GET', `/businesses/${a.id}/parties`)).status).toBe(404);

    const member = (await a.call('POST', '/team', { mobile: '9200000003', name: 'Helper', role: 'STAFF' })).body;
    const as = (m: string, path: string, body?: object) => stranger.call(m, `/businesses/${a.id}${path}`, body);
    expect((await as('GET', '/parties')).status).toBe(200);
    expect((await as('POST', `/parties/${p.id}/entries`, { kind: 'GOT', amountPaise: 1, entryDate: day })).status).toBe(201);
    for (const [m, path] of [['GET', '/dashboard'], ['GET', '/reports/profit'], ['GET', '/cash'], ['GET', '/staff'], ['DELETE', `/entries/${e.id}`], ['DELETE', ''], ['GET', '/team']]) expect((await as(m, path)).status).toBe(403);
    await a.call('DELETE', `/team/${member.id}`);
    expect((await as('GET', '/parties')).status).toBe(404);
  });
  it('links a team member who first logs in after being added', async () => {
    const a = await (await t.login('9200000004')).shop({ name: 'Later' });
    await a.call('POST', '/team', { mobile: '9200000005', name: 'New', role: 'MANAGER' });
    const m = await t.login('9200000005');
    expect((await m.call('GET', '/businesses')).body).toMatchObject([{ name: 'Later', role: 'MANAGER' }]);
  });
});
