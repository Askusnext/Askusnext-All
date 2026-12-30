/**
 * Whether this is a real server. Only a database on this very computer makes it a test one, so a forgotten NODE_ENV on a
 * server can never switch on the fixed login code or anything else meant for development.
 */
export function isLive(env: Record<string, unknown> = process.env) {
  if (env.NODE_ENV === 'production') return true;
  try { return !['localhost', '127.0.0.1', '[::1]'].includes(new URL(String(env.DATABASE_URL)).hostname); } catch { return true; }
}

/** Where the Khata website is. By itself it is the /khata part of the solutions website. */
export const webUrl = (env: Record<string, unknown> = process.env) =>
  (String(env.KHATA_WEB_URL ?? '').trim() || `${(String(env.SOLUTIONS_WEB_URL ?? '').trim() || 'http://localhost:3005').replace(/\/$/, '')}/khata`).replace(/\/$/, '');

/** The address a request really came from. Each proxy adds the address it saw at the end of the list, so only as many as we run ourselves are believed. */
export function clientIp(req: { headers: Record<string, unknown>; socket: { remoteAddress?: string } }, env: Record<string, unknown> = process.env) {
  const ours = Number(env.KHATA_PROXIES || (isLive(env) ? 1 : 0)), seen = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return (ours > 0 && seen.at(-ours)) || req.socket.remoteAddress || '';
}

/** One visitor for the rate limits. A home or phone has a whole block of IPv6 addresses, so the block counts as one. */
export function visitor(ip = '') {
  const v4 = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) return v4[1];
  const [a, b] = ip.split('::'), left = a ? a.split(':') : [], right = b ? b.split(':') : [];
  const all = b === undefined ? left : [...left, ...Array<string>(Math.max(8 - left.length - right.length, 0)).fill('0'), ...right];
  return all.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':');
}

/**
 * Whether a request holds far more than any screen sends. Checking every field of hundreds of thousands of rows would keep all
 * other shops waiting, so such a request is turned away before that starts. The largest real one is a price list of 5,000 items.
 */
export function tooMuch(body: unknown, most = 25_000, deep = 8) {
  let left = most, level: unknown[] = [body];
  for (let d = 0; level.length; d++) {
    if (d > deep) return true;
    const next: unknown[] = [];
    for (const v of level) {
      if (typeof v !== 'object' || v === null) continue;
      const inside = Array.isArray(v) ? v : Object.values(v);
      if ((left -= inside.length) < 0) return true;
      for (const x of inside) if (typeof x === 'object' && x !== null) next.push(x);
    }
    level = next;
  }
  return false;
}
