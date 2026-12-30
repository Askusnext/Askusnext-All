import { Client } from 'pg';
import { start } from './setup';

// Without the fixed code and with a sender, so the limits that protect the message bill are the real ones.
let t: Awaited<ReturnType<typeof start>>, pg: Client, sent = 0;
const real = global.fetch;
beforeAll(async () => {
  t = await start('login', { DUMMY_OTP_CODE: '', MSG91_AUTH_KEY: 'k', MSG91_TEMPLATE_ID: 't', KHATA_OTP_HOURLY_LIMIT: '13' });
  pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  global.fetch = ((url: string, o: RequestInit) => { if (String(url).includes('msg91')) { sent++; return Promise.resolve(new Response('{"type":"success"}')); } return real(url, o); }) as typeof fetch;
});
afterAll(async () => { global.fetch = real; await pg.end(); await t.app.close(); });
const ask = async (mobile: string) => (await t.http('POST', '/auth/request-otp', { mobile }));
const older = (mobile: string, by: string) => pg.query(`UPDATE identity.otp_codes SET created_at=created_at-$2::interval WHERE identifier=$1`, [`khata:+91${mobile}`, by]);

it('sends one code when many are asked for at the same moment', async () => {
  const r = await Promise.all(Array.from({ length: 15 }, () => ask('9000000001')));
  expect(r.filter((x) => x.status === 200)).toHaveLength(1);
  expect(sent).toBe(1);
});
it('sends one number at most five codes in ten minutes and ten in a day', async () => {
  let ok = 1;
  for (let i = 0; i < 14; i++) { await older('9000000001', i % 5 === 4 ? '11 minutes' : '31 seconds'); if ((await ask('9000000001')).status === 200) ok++; }
  expect(ok).toBe(10);
  expect((await ask('9000000001')).body.message).toMatch(/today/);
});
it('stops sending when the whole server reaches its hourly limit', async () => {
  await pg.query(`UPDATE identity.otp_codes SET created_at=now()-interval '50 minutes'`);
  // Codes of the other Askus apps are not ours to count.
  await pg.query(`INSERT INTO identity.otp_codes (identifier, code_hash, expires_at) SELECT 'someone'||n||'@askus.example', 'x', now() FROM generate_series(1,50) n`);
  const r = [];
  for (const m of ['9000000011', '9000000012', '9000000013', '9000000014', '9000000015']) r.push((await ask(m)).status);
  expect(r).toEqual([200, 200, 200, 503, 503]);
});
it('the fixed test code does not work', async () => expect((await t.http('POST', '/auth/verify-otp', { mobile: '9000000011', code: '123456' })).status).toBe(401));
