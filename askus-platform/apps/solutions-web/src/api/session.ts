import { sendWithProgress, trackUpload } from '../lib/uploadProgress';
import { notification } from 'antd';
import { markSignedIn } from './sessionLife';

// Shared OTP session handling for the staff app and the customer portal.
// Both talk to the central AskUs identity API (/auth/*); they only differ in
// which localStorage keys hold the tokens.
export const BASE = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api';

export interface SessionKeys { access: string; refresh: string }
export const STAFF_KEYS: SessionKeys = { access: 'tms_token', refresh: 'tms_refresh' };
export const CUSTOMER_KEYS: SessionKeys = { access: 'askus_customer_token', refresh: 'askus_customer_refresh' };

interface Tokens { accessToken: string; refreshToken: string; expiresIn: number }

export interface Me {
  id: string;
  name: string;
  email: string | null;
  mobile: string | null;
  role: 'SuperAdmin' | 'Admin' | 'Employee' | 'Agent' | 'Customer';
  permissions?: string[];
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  branchId: string;
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    const msg = Array.isArray(err.message) ? err.message.join(', ') : err.message;
    throw Object.assign(new Error(msg || 'Request failed'), { code: err.code as string | undefined });
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const postJson = <T>(path: string, body: unknown) =>
  fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => parse<T>(r));

export interface OtpResult {
  sent: boolean;
  status?: 'PENDING' | 'REJECTED';
  /** First sign-in: the other contact still has to be supplied. */
  needs?: 'email' | 'mobile';
  /** Both channels on a first sign-in, email only afterwards (or WhatsApp, if it was asked for). */
  channels?: ('sms' | 'email' | 'whatsapp')[];
  emailHint?: string;
  /** A code sent on WhatsApp to a verified account: the number it went to, masked. */
  mobileHint?: string;
  /** WhatsApp was asked for but could not be used; the code went by SMS or email instead. */
  whatsappFailed?: boolean;
  /** The email provider could not deliver the code; it went by SMS instead if a mobile was on file. */
  emailFailed?: boolean;
}

/** Second contact of a first sign-in; `identifier` is omitted when the account already has it. */
export interface OtherContact { identifier?: string; code: string }

export const requestOtp = (identifier: string, app?: 'staff', otherIdentifier?: string, channel?: 'whatsapp') =>
  postJson<OtpResult>('/auth/request-otp', { identifier, app, otherIdentifier, channel });

/** What the sign-in screens may offer (is WhatsApp set up on the server?). Public, carries no secrets. */
export const fetchAuthOptions = () => fetch(`${BASE}/auth/options`).then((r) => parse<{ whatsapp: boolean }>(r));

export function saveTokens(keys: SessionKeys, t: Tokens) {
  localStorage.setItem(keys.access, t.accessToken);
  localStorage.setItem(keys.refresh, t.refreshToken);
}

export async function signInWithOtp(keys: SessionKeys, identifier: string, code: string, other?: OtherContact): Promise<{ token: string; me: Me }> {
  const tokens = await postJson<Tokens>('/auth/verify-otp', { identifier, code, otherIdentifier: other?.identifier, otherCode: other?.code });
  saveTokens(keys, tokens);
  markSignedIn(keys.access);
  const me = await authFetch<Me>(keys, '/users/me');
  return { token: tokens.accessToken, me };
}

export function clearSession(keys: SessionKeys) {
  const refresh = localStorage.getItem(keys.refresh);
  if (refresh) void postJson('/auth/logout', { refreshToken: refresh }).catch(() => undefined);
  localStorage.removeItem(keys.access);
  localStorage.removeItem(keys.refresh);
  localStorage.removeItem(`${keys.access}_exp`);
}

// One refresh in flight per session so concurrent 401s do not rotate the token twice.
const refreshing = new Map<string, Promise<boolean>>();

function refreshTokens(keys: SessionKeys): Promise<boolean> {
  const pending = refreshing.get(keys.refresh);
  if (pending) return pending;

  const seen = localStorage.getItem(keys.refresh);
  const run = oneTabAtATime(`askus-refresh-${keys.refresh}`, async () => {
    const refreshToken = localStorage.getItem(keys.refresh);
    if (!refreshToken) return false;
    // Another tab renewed it while we waited: use that. Sending the old token again would look like theft to the
    // server, which then signs the person out everywhere.
    if (refreshToken !== seen) return true;
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }),
    }).catch(() => null);
    if (res?.ok) {
      saveTokens(keys, (await res.json()) as Tokens);
      return true;
    }
    // Only a refusal ends the session. No network, or the server restarting, is tried again on the next request.
    if (res && (res.status === 401 || res.status === 403)) {
      localStorage.removeItem(keys.access);
      localStorage.removeItem(keys.refresh);
      localStorage.removeItem(`${keys.access}_exp`);
    }
    return false;
  }).finally(() => refreshing.delete(keys.refresh));
  refreshing.set(keys.refresh, run);
  return run;
}

/** Holds a lock shared by every tab of this site, where the browser has one. */
function oneTabAtATime<T>(name: string, work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? (locks.request(name, work) as Promise<T>) : work();
}

export async function authFetch<T>(
  keys: SessionKeys,
  path: string,
  init: { method?: string; body?: unknown; isFormData?: boolean } = {},
): Promise<T> {
  const send = (onProgress?: (pct: number) => void) => {
    const headers: Record<string, string> = {};
    const token = localStorage.getItem(keys.access);
    if (token) headers.Authorization = `Bearer ${token}`;
    if (!init.isFormData && init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (onProgress) return sendWithProgress(init.method ?? 'POST', `${BASE}${path}`, headers, init.body as FormData, onProgress);
    return fetch(`${BASE}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : init.isFormData ? (init.body as FormData) : JSON.stringify(init.body),
    });
  };

  const run = async (onProgress?: (pct: number) => void) => {
    const first = await send(onProgress);
    return first.status === 401 && (await refreshTokens(keys)) ? send(onProgress) : first;
  };
  // A form that carries a file shows the upload alert until the server has answered.
  const file = init.isFormData ? [...(init.body as FormData).values()].find((v): v is File => v instanceof File) : undefined;
  const res = file ? await trackUpload(file.name, run) : await run();
  // Still holding a refresh token means the renewal could not be made just now, not that the session ended.
  if (res.status === 401 && !localStorage.getItem(keys.refresh)) {
    notification.warning({ message: 'Session expired', description: 'Please sign in again.', key: 'session-expired' });
  }
  return parse<T>(res);
}

/** Fetches a protected file (for example a customer document) and returns a temporary local URL to open it. */
export async function authFileUrl(keys: SessionKeys, path: string): Promise<string> {
  const send = () => {
    const token = localStorage.getItem(keys.access); // same place saveTokens/authFetch use
    return fetch(`${BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  };
  let res = await send();
  if (res.status === 401 && (await refreshTokens(keys))) res = await send();
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error((Array.isArray(err.message) ? err.message.join(', ') : err.message) || 'Could not open the file');
  }
  return URL.createObjectURL(await res.blob());
}
