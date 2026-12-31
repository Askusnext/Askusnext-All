import { ASKUS_API, at } from './site';

const BASE = `${ASKUS_API}/khata`;
interface Session { accessToken: string; refreshToken: string }

export class ApiError extends Error {
  /** `code` names a refusal the page can do something about, such as APPROVAL. */
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

/**
 * Two ways to be signed in. A shopkeeper signs in here. Someone who came from Askus ERP (/khata/app?from=erp) keeps using the
 * login they have there: its tokens stay where the ERP keeps them, so both pages always share the newest ones.
 */
const OWN = 'khata_session', CAME_FROM = 'khata_from', ERP = { access: 'tms_token', refresh: 'tms_refresh', ends: 'tms_token_exp' };
if (typeof window !== 'undefined') {
  const url = new URL(location.href);
  if (url.searchParams.get('from') === 'erp') {
    localStorage.setItem(CAME_FROM, 'erp');
    url.searchParams.delete('from');
    history.replaceState(history.state, '', url);
  }
}
/** Signed in through Askus ERP. */
export const fromErp = () => localStorage.getItem(CAME_FROM) === 'erp' && !!localStorage.getItem(ERP.refresh);
export const session = {
  get: (): Session | null => {
    if (fromErp()) return { accessToken: localStorage.getItem(ERP.access) ?? '', refreshToken: localStorage.getItem(ERP.refresh)! };
    try { return JSON.parse(localStorage.getItem(OWN) ?? 'null'); } catch { return null; }
  },
  /** After signing in here. */
  start: (s: Session) => { localStorage.removeItem(CAME_FROM); localStorage.setItem(OWN, JSON.stringify(s)); },
  clear: () => { if (fromErp()) Object.values(ERP).forEach((k) => localStorage.removeItem(k)); else localStorage.removeItem(OWN); },
};

/** One tab at a time, and never while the ERP renews the same login: a token that is used twice looks stolen to the server. */
const alone = <T>(name: string, work: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request(name, work) as Promise<T>) : work());
let refreshing: Promise<boolean> | null = null;
/** Many requests can find the token expired at once; they all wait for one refresh. */
function refresh(used: string) {
  const erp = fromErp();
  refreshing ??= alone(erp ? `askus-refresh-${ERP.refresh}` : 'khata-refresh', async () => {
    const s = session.get();
    if (!s) return false;
    if (s.accessToken !== used) return true; // renewed by another tab while this one waited
    const res = await fetch(`${erp ? ASKUS_API : BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }) });
    if (res.ok) {
      const next = (await res.json()) as Session;
      if (erp) { localStorage.setItem(ERP.access, next.accessToken); localStorage.setItem(ERP.refresh, next.refreshToken); } else localStorage.setItem(OWN, JSON.stringify(next));
    } else if (res.status === 401 || res.status === 403) session.clear();
    return res.ok;
  }).finally(() => { refreshing = null; });
  return refreshing;
}

async function raw(method: string, path: string, body?: unknown): Promise<Response> {
  const erp = fromErp();
  let token: string | undefined;
  const send = () => {
    token = session.get()?.accessToken;
    const form = body instanceof FormData;
    return fetch(BASE + path, {
      method,
      headers: { ...(body && !form ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    });
  };
  try {
    let res = await send();
    if (res.status === 401 && !path.startsWith('/auth/verify') && session.get()) {
      if (await refresh(token ?? '')) res = await send();
      else if (!session.get()) location.assign(erp ? '/login' : at('/login')); // the ERP has a login page of its own
    }
    if (res.ok) return res;
    const err = (await res.json().catch(() => null)) as { message?: string | string[]; code?: string } | null;
    const msg = Array.isArray(err?.message) ? err.message[0] : err?.message;
    throw new ApiError(res.status === 429 ? 'Too many tries. Wait a minute and try again.' : res.status >= 500 && res.status !== 503 ? 'Something went wrong on the server. Try again.' : msg ?? 'The request failed', res.status, err?.code);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(navigator.onLine ? 'The server did not answer. Try again in a few seconds.' : 'No internet. Check your connection and try again.', 0);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await raw(method, path, body);
  return (res.status === 204 ? null : await res.json()) as T;
}
/** Photos the public may see, such as those in an online shop. */
export const publicUrl = (path: string) => BASE + path;
export const apiBlob = async (method: string, path: string, body?: unknown) => (await raw(method, path, body)).blob();
export const blob = (path: string) => apiBlob('GET', path);
/** Saves a file. A long report is made in the background instead, and then this answers 'queued'. */
export async function download(path: string, body?: unknown): Promise<'saved' | 'queued'> {
  const res = await raw(body ? 'POST' : 'GET', path, body);
  if (res.status === 202) return 'queued';
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
