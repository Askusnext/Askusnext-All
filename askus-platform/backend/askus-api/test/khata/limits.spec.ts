import { lock, unlock } from '../../src/khata/common/secrets';
import { clientIp, isLive, tooMuch, visitor, webUrl } from '../../src/khata/common/settings';
import { matcher, readBill } from '../../src/khata/bill-reader';

describe('one request cannot keep the server busy', () => {
  const cell = (text: string, i: number) => ({ text, x: (i % 30) * 40, y: Math.floor(i / 30) * 20, w: 38, h: 18 });
  it('turns away far more than any screen sends, before looking at it', () => {
    const rows = (n: number) => ({ items: Array.from({ length: n }, () => ({ itemId: 'x', price: 1, mrp: 2 })) });
    expect(tooMuch(rows(5000))).toBe(false);
    expect(tooMuch(rows(10_000))).toBe(true);
    expect(tooMuch(Array(300_000).fill(null))).toBe(true);
    expect(tooMuch([[[[[[[[[[1]]]]]]]]]])).toBe(true);
    expect([tooMuch(undefined), tooMuch('text'), tooMuch({})]).toEqual([false, false, false]);
  });
  it('matching items stays quick in a shop with thousands of them', () => {
    const find = matcher(Array.from({ length: 10_000 }, (_, i) => `Brand${i % 97} Product ${i} ${i % 13}00g`)), at = Date.now();
    for (let i = 0; i < 20; i++) find(`Brand${i} Product 5 kg`);
    expect(Date.now() - at).toBeLessThan(5000);
  });
  it('strange text on a bill does not keep the reader busy', () => {
    for (const junk of ['9'.repeat(300), '1,'.repeat(150), 'a '.repeat(150), '-'.repeat(300), ' '.repeat(300), '1.'.repeat(150), 'GSTIN '.repeat(50), '12/'.repeat(100), 'A1'.repeat(150)]) {
      const at = Date.now();
      readBill(Array.from({ length: 84 }, (_, i) => cell(junk, i)), { today: '2026-12-28' });
      expect([junk.slice(0, 6), Date.now() - at < 1500]).toEqual([junk.slice(0, 6), true]);
    }
  });
});

describe('settings of a real server', () => {
  const live = 'postgres://u:p@db.example/askus';
  it('keeps no payment key and makes no backup without a key of its own', () => {
    const before = { ...process.env };
    try {
      Object.assign(process.env, { DATABASE_URL: live, OTP_SECRET: 'b'.repeat(40), KHATA_DATA_KEY: '' });
      expect(() => lock(Buffer.from('x'), 'payment-keys', 'shop')).toThrow(/not set up/);
      process.env.KHATA_DATA_KEY = 'too short';
      expect(() => lock(Buffer.from('x'), 'payment-keys', 'shop')).toThrow(/not set up/);
      process.env.KHATA_DATA_KEY = 'c'.repeat(40);
      expect(unlock(lock(Buffer.from('x'), 'payment-keys', 'shop'), 'payment-keys', 'shop')?.toString()).toBe('x');
    } finally { process.env = before; }
  });
  it('believes only the address our own proxy saw', () => {
    const req = (list: string) => ({ headers: { 'x-forwarded-for': list }, socket: { remoteAddress: '10.0.0.1' } });
    expect(clientIp(req('1.1.1.1, 2.2.2.2'), { DATABASE_URL: live })).toBe('2.2.2.2');
    expect(clientIp(req('1.1.1.1, 2.2.2.2'), { DATABASE_URL: live, KHATA_PROXIES: '2' })).toBe('1.1.1.1');
    expect(clientIp(req(''), { DATABASE_URL: live })).toBe('10.0.0.1');
    expect(clientIp(req('1.1.1.1'), { DATABASE_URL: 'postgres://a:a@localhost/askus' })).toBe('10.0.0.1');
  });
  it('finds its website under the solutions website', () => {
    expect(webUrl({ SOLUTIONS_WEB_URL: 'https://solutions.example/' })).toBe('https://solutions.example/khata');
    expect(webUrl({ SOLUTIONS_WEB_URL: 'https://solutions.example', KHATA_WEB_URL: 'https://khata.example/' })).toBe('https://khata.example');
  });
  it('a forgotten NODE_ENV does not switch on the test login', () => {
    expect(isLive({ DATABASE_URL: 'postgres://u:p@postgres.railway.internal:5432/railway' })).toBe(true);
    expect(isLive({ NODE_ENV: 'development', DATABASE_URL: live })).toBe(true);
    expect(isLive({})).toBe(true);
    expect(isLive({ NODE_ENV: 'development', DATABASE_URL: 'postgres://khata:khata@localhost:5450/khata' })).toBe(false);
  });
  it('counts a whole block of IPv6 addresses as one visitor', () => {
    expect(visitor('::ffff:10.1.2.3')).toBe('10.1.2.3');
    expect(visitor('2401:4900:1c2a:7::1')).toBe(visitor('2401:4900:1c2a:0007:aaaa:bbbb:cccc:dddd'));
    expect(visitor('2401:4900:1c2a:8::1')).not.toBe(visitor('2401:4900:1c2a:7::1'));
    expect(visitor('::1')).toBe('0:0:0:0');
  });
});
