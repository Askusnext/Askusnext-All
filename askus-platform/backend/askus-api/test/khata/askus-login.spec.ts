import { Client } from 'pg';
import WebSocket from 'ws';
import { start } from './setup';

/** The Askus login and the Khata login are for the same people, but only the first may open staff pages. */
let t: Awaited<ReturnType<typeof start>>, pg: Client;
const MOBILE = '9100000001', EMAIL = 'asha@askus.example';
const ids = { identifier: MOBILE, otherIdentifier: EMAIL };
const signIn = async () => {
  await t.askus('POST', '/auth/request-otp', { identifier: MOBILE });
  return (await t.askus('POST', '/auth/verify-otp', { identifier: MOBILE, code: '123456' })).body as { accessToken: string; refreshToken: string };
};
beforeAll(async () => {
  t = await start('askus_login', { SUPER_ADMIN_IDENTIFIER: `${MOBILE},${EMAIL}` });
  pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  await t.askus('POST', '/auth/request-otp', ids);
  expect((await t.askus('POST', '/auth/verify-otp', { ...ids, code: '123456', otherCode: '123456' })).status).toBe(200);
  await pg.query(`UPDATE identity.users SET full_name='Asha Rao' WHERE email=$1`, [EMAIL]);
});
afterAll(async () => { await pg.end(); await t.app.close(); });

describe('staff who are signed in to Askus', () => {
  it('open Khata without signing in again, and see the shops that added them', async () => {
    const owner = await t.login('9100000002'), theirs = await owner.shop({ name: 'Added me' });
    await pg.query(`INSERT INTO khata.members (business_id, mobile, name, role) VALUES ($1,$2,'Asha','MANAGER')`, [theirs.id, `+91${MOBILE}`]);
    const me = t.as((await signIn()).accessToken);
    expect((await me.call('GET', '/auth/me')).body).toMatchObject({ mobile: `+91${MOBILE}`, staff: true });
    expect((await me.call('GET', '/businesses')).body).toEqual([expect.objectContaining({ name: 'Added me', role: 'MANAGER' })]);
    const mine = await me.shop({ name: 'Askus counter' });
    expect((await mine.call('POST', '/parties', { type: 'CUSTOMER', name: 'Ravi' })).status).toBe(201);
  });
  it('are signed out of Khata at once when they sign out of Askus', async () => {
    const s = await signIn(), me = t.as(s.accessToken), shops = (await me.call('GET', '/businesses')).body;
    const next = (await t.askus('POST', '/auth/refresh', { refreshToken: s.refreshToken })).body;
    expect((await t.as(next.accessToken).call('GET', '/businesses')).status).toBe(200);
    await t.askus('POST', '/auth/logout', { refreshToken: next.refreshToken });
    for (const path of ['/businesses', `/businesses/${shops[0].id}/parties`]) expect((await t.as(next.accessToken).call('GET', path)).status).toBe(401);
  });
  it('keep the name of the staff list', async () => {
    expect((await t.as((await signIn()).accessToken).call('PATCH', '/auth/me', { fullName: 'Someone else' })).status).toBe(403);
    expect((await pg.query(`SELECT full_name FROM identity.users WHERE email=$1`, [EMAIL])).rows[0].full_name).toBe('Asha Rao');
  });
});

describe('a Khata login, which needs only the mobile', () => {
  it('is the same person, but opens no staff page', async () => {
    const staff = (await signIn()).accessToken, khata = await t.login(MOBILE);
    expect((await khata.call('GET', '/auth/me')).body.id).toBe((await t.as(staff).call('GET', '/auth/me')).body.id);
    expect((await t.askus('GET', '/admin/users', undefined, staff)).status).toBe(200);
    expect((await t.askus('GET', '/admin/users', undefined, khata.token)).status).toBe(401);
    expect((await t.askus('POST', '/auth/refresh', { refreshToken: khata.refreshToken })).status).toBe(401);
    // That try must not have ended the login either.
    expect((await t.http('POST', '/auth/refresh', { refreshToken: khata.refreshToken })).status).toBe(200);
  });
  it('opens no live staff connection', async () => {
    const khata = await t.login(MOBILE), staff = (await signIn()).accessToken;
    const says = (token: string) => new Promise<string>((done) => {
      const ws = new WebSocket(`${t.root.replace('http', 'ws').replace(/\/api$/, '')}/ws/chat`, { headers: { Origin: 'http://localhost:3005' } });
      ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
      ws.on('message', (d) => { done(JSON.parse(d.toString()).type); ws.close(); });
      ws.on('close', () => done('closed'));
      ws.on('error', () => done('error'));
    });
    expect(await says(staff)).toBe('ready');
    expect(await says(khata.token)).toBe('closed');
  });
  it('neither side accepts the code of the other', async () => {
    await pg.query('DELETE FROM identity.otp_codes');
    await t.http('POST', '/auth/request-otp', { mobile: MOBILE });
    expect((await t.askus('POST', '/auth/verify-otp', { identifier: MOBILE, code: '123456' })).status).toBe(401);
    await pg.query('DELETE FROM identity.otp_codes');
    await t.askus('POST', '/auth/request-otp', { identifier: MOBILE });
    expect((await t.http('POST', '/auth/verify-otp', { mobile: MOBILE, code: '123456' })).status).toBe(401);
  });
  it('does not renew a staff login', async () => {
    const s = await signIn();
    expect((await t.http('POST', '/auth/refresh', { refreshToken: s.refreshToken })).status).toBe(401);
    expect((await t.askus('POST', '/auth/refresh', { refreshToken: s.refreshToken })).status).toBe(200);
  });
});

it('the other Askus pages read requests as before', async () => {
  expect((await t.askus('POST', '/auth/request-otp', { identifier: 'x'.repeat(200_000) })).status).toBe(413);
  expect((await t.http('POST', '/auth/request-otp', { mobile: 'x'.repeat(200_000) })).status).toBe(400);
  expect((await t.http('POST', '/auth/request-otp', { mobile: 'x'.repeat(1_100_000) })).status).toBe(413);
  expect((await t.askus('GET', '/businesses')).status).toBe(404);
});
