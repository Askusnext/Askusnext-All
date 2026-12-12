import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authFetch, STAFF_KEYS } from '../src/api/session';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** A server that accepts only the newest access token and counts the refreshes it is asked for. */
function server(refresh: () => Promise<Response>) {
  const calls = { refresh: 0 };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/auth/refresh')) { calls.refresh++; return refresh(); }
    return (init.headers as Record<string, string>).Authorization === 'Bearer new' ? json(200, { ok: true }) : json(401, { message: 'Unauthorized' });
  }));
  return calls;
}

beforeEach(() => {
  // A stand-in: the test runner's own localStorage is not usable under this Node version.
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
  });
  localStorage.setItem(STAFF_KEYS.access, 'old');
  localStorage.setItem(STAFF_KEYS.refresh, 'r1');
});
afterEach(() => vi.unstubAllGlobals());

describe('keeping the sign-in alive', () => {
  it('renews an expired access token and repeats the request', async () => {
    const calls = server(async () => json(200, { accessToken: 'new', refreshToken: 'r2', expiresIn: 900 }));
    await expect(authFetch(STAFF_KEYS, '/x')).resolves.toEqual({ ok: true });
    expect(calls.refresh).toBe(1);
  });

  it('stays signed in when the network is down or the server is restarting', async () => {
    for (const fail of [async () => { throw new TypeError('offline'); }, async () => json(502, {})]) {
      server(fail as () => Promise<Response>);
      await expect(authFetch(STAFF_KEYS, '/x')).rejects.toThrow();
      expect(localStorage.getItem(STAFF_KEYS.refresh)).toBe('r1');
    }
  });

  it('signs out when the server refuses the session', async () => {
    server(async () => json(401, { message: 'Unauthorized' }));
    await expect(authFetch(STAFF_KEYS, '/x')).rejects.toThrow();
    expect(localStorage.getItem(STAFF_KEYS.refresh)).toBeNull();
  });

  it('uses what another tab renewed instead of sending the old token again', async () => {
    const calls = server(async () => json(401, {}));
    // The other tab holds the lock first and finishes its renewal before we get it.
    vi.stubGlobal('navigator', { locks: { request: async (_n: string, work: () => Promise<boolean>) => {
      localStorage.setItem(STAFF_KEYS.access, 'new');
      localStorage.setItem(STAFF_KEYS.refresh, 'r2');
      return work();
    } } });
    await expect(authFetch(STAFF_KEYS, '/x')).resolves.toEqual({ ok: true });
    expect(calls.refresh).toBe(0);
    expect(localStorage.getItem(STAFF_KEYS.refresh)).toBe('r2');
  });
});
