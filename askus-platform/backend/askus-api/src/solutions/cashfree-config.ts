/**
 * Where the Cashfree keys are read from. The Askus Solutions names (CASHFREE_APP_ID, CASHFREE_SECRET_KEY, CASHFREE_ENV) are
 * used first; the names the Askus Taxi service uses (CASHFREE_PG_CLIENT_ID, CASHFREE_PG_CLIENT_SECRET, CASHFREE_PG_BASE_URL,
 * CASHFREE_PG_ENABLED) work too, so the same account's variables can be copied across as they are.
 */
type Env = Record<string, string | undefined>;

export interface CashfreeSettings { appId: string; secret: string; base: string; production: boolean }

export function cashfreeSettings(env: Env): CashfreeSettings | null {
  const off = ['false', '0', 'no', 'off'].includes((env.CASHFREE_PG_ENABLED ?? '').trim().toLowerCase());
  const appId = (env.CASHFREE_APP_ID || env.CASHFREE_PG_CLIENT_ID || '').trim();
  const secret = (env.CASHFREE_SECRET_KEY || env.CASHFREE_PG_CLIENT_SECRET || '').trim();
  if (off || !appId || !secret) return null;
  const given = (env.CASHFREE_PG_BASE_URL || '').trim().replace(/\/+$/, '');
  const production = given ? !/sandbox|test/i.test(given) : (env.CASHFREE_ENV ?? 'sandbox').toLowerCase() === 'production';
  const base = given ? (given.endsWith('/pg') ? given : `${given}/pg`) : production ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
  return { appId, secret, base, production };
}

const KEYS = ['CASHFREE_APP_ID', 'CASHFREE_SECRET_KEY', 'CASHFREE_ENV', 'CASHFREE_PG_ENABLED', 'CASHFREE_PG_CLIENT_ID', 'CASHFREE_PG_CLIENT_SECRET', 'CASHFREE_PG_BASE_URL'];

/** The same, reading each setting through a getter (Nest's ConfigService). */
export const cashfreeFrom = (get: (key: string) => string | undefined) => cashfreeSettings(Object.fromEntries(KEYS.map((k) => [k, get(k)])));
