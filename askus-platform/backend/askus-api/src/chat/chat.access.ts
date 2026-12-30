import { createHmac } from 'crypto';
import type { AuthUser } from '../common/access';
import { XLS_MIME, XLSX_MIME } from '../common/excel';
import { toTmsRole } from '../solutions/tms-role';
import type { AttachmentKind } from './chat.entities';

/**
 * Team chat and calls are for Askus staff only: Super Admin, Admin and Employee.
 * Agents (business partners), Customers and product admins never get in.
 */
export const canUseChat = (user: Pick<AuthUser, 'roles'> | null | undefined) => {
  if (!user?.roles?.length) return false;
  const role = toTmsRole(user.roles);
  return role === 'SuperAdmin' || role === 'Admin' || role === 'Employee';
};

export const MB = 1024 * 1024;
export const MAX_GROUP_MEMBERS = 50;
export const MAX_BODY = 4000;
/** How long after sending it a person may still edit their last message. */
export const EDIT_WINDOW_MS = 60 * 60 * 1000;
/** Calls are peer to peer (every person sends to every other person), which stays smooth up to about this many. */
export const MAX_CALL_PARTICIPANTS = 6;

interface TypeRule { ext: string; kind: AttachmentKind; maxBytes: number }

/** What may be shared in a chat: pictures, short videos, PDFs, Word and Excel files. */
export const ATTACHMENT_TYPES: Record<string, TypeRule> = {
  'image/jpeg': { ext: 'jpg', kind: 'image', maxBytes: 15 * MB },
  'image/png': { ext: 'png', kind: 'image', maxBytes: 15 * MB },
  'image/webp': { ext: 'webp', kind: 'image', maxBytes: 15 * MB },
  'image/gif': { ext: 'gif', kind: 'image', maxBytes: 15 * MB },
  'video/mp4': { ext: 'mp4', kind: 'video', maxBytes: 100 * MB },
  'video/webm': { ext: 'webm', kind: 'video', maxBytes: 100 * MB },
  'video/quicktime': { ext: 'mov', kind: 'video', maxBytes: 100 * MB },
  'application/pdf': { ext: 'pdf', kind: 'file', maxBytes: 25 * MB },
  'application/msword': { ext: 'doc', kind: 'file', maxBytes: 25 * MB },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: 'docx', kind: 'file', maxBytes: 25 * MB },
  [XLS_MIME]: { ext: 'xls', kind: 'file', maxBytes: 25 * MB },
  [XLSX_MIME]: { ext: 'xlsx', kind: 'file', maxBytes: 25 * MB },
};

export const ATTACHMENT_EXTS = [...new Set(Object.values(ATTACHMENT_TYPES).map((t) => t.ext))];

/** The largest single chat file; the local fallback storage refuses anything bigger. */
export const MAX_ATTACHMENT_BYTES = Math.max(...Object.values(ATTACHMENT_TYPES).map((t) => t.maxBytes));

export function attachmentRule(contentType: string, size: number): { rule: TypeRule } | { error: string } {
  const rule = ATTACHMENT_TYPES[contentType];
  if (!rule) return { error: 'Only pictures, videos, PDF, Word and Excel files can be shared.' };
  if (!Number.isInteger(size) || size < 1) return { error: 'The file is empty.' };
  if (size > rule.maxBytes) return { error: `That file is too large (the limit is ${Math.round(rule.maxBytes / MB)} MB for this type).` };
  return { rule };
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** A chat storage key. The conversation id inside it must be the conversation the file is attached to. */
export const chatKeyPattern = (conversationId: string) =>
  new RegExp(`^chat/${conversationId}/${UUID}\\.(${ATTACHMENT_EXTS.join('|')})$`, 'i');

/** Any chat storage key; used by the local-storage fallback, which has no conversation in hand. */
export const ANY_CHAT_KEY = new RegExp(`^chat/${UUID}/${UUID}\\.(${ATTACHMENT_EXTS.join('|')})$`, 'i');

export const directKeyOf = (a: string, b: string) => [a, b].sort().join(':');

export interface IceServer { urls: string | string[]; username?: string; credential?: string }

/** STUN always, plus TURN (needed behind strict office firewalls) when the server has one configured directly (coturn or a fixed pair). */
function staticIceServers(userId: string, now = Date.now()): IceServer[] {
  const stun = (process.env.CHAT_STUN_URLS ?? 'stun:stun.l.google.com:19302').split(',').map((s) => s.trim()).filter(Boolean);
  const list: IceServer[] = stun.length ? [{ urls: stun }] : [];
  const turn = (process.env.CHAT_TURN_URLS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!turn.length) return list;
  const secret = process.env.CHAT_TURN_SECRET;
  if (secret) {
    // coturn "use-auth-secret": a username that carries its own expiry, and an HMAC of it as the password.
    const username = `${Math.floor(now / 1000) + 6 * 3600}:${userId}`;
    list.push({ urls: turn, username, credential: createHmac('sha1', secret).update(username).digest('base64') });
  } else if (process.env.CHAT_TURN_USERNAME && process.env.CHAT_TURN_CREDENTIAL) {
    list.push({ urls: turn, username: process.env.CHAT_TURN_USERNAME, credential: process.env.CHAT_TURN_CREDENTIAL });
  }
  return list;
}

/** One shared TURN credential for every call (not per user); kept a while so a busy minute does not call Cloudflare repeatedly. */
let cfCache: { at: number; servers: IceServer[] } | null = null;
/** Test-only: forget the cached Cloudflare credential so the next call asks again. */
export const cfCacheReset = () => { cfCache = null; };
const CF_TTL_SEC = 24 * 3600;
const CF_REFRESH_MS = 23 * 3600 * 1000; // asked again well before the 24h credential expires

/** A fresh (or cached) TURN credential from Cloudflare Calls, or null if it is not configured or the call failed. */
async function cloudflareTurn(fetchFn: typeof fetch): Promise<IceServer[] | null> {
  const id = process.env.CHAT_CF_TURN_ID;
  const token = process.env.CHAT_CF_TURN_TOKEN;
  if (!id || !token) return null;
  if (cfCache && Date.now() - cfCache.at < CF_REFRESH_MS) return cfCache.servers;
  try {
    const res = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: CF_TTL_SEC }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { iceServers?: { urls?: string[]; username?: string; credential?: string } };
    const ice = data.iceServers;
    if (!ice?.urls?.length || !ice.username || !ice.credential) return null;
    const servers: IceServer[] = [{ urls: ice.urls, username: ice.username, credential: ice.credential }];
    cfCache = { at: Date.now(), servers };
    return servers;
  } catch {
    return null; // Cloudflare unreachable: fall back to our own STUN/TURN rather than fail the call
  }
}

/**
 * The ICE servers a call uses: Cloudflare Calls' TURN relay when it is configured (works through any firewall,
 * including two people on different strict networks), otherwise our own STUN, plus TURN if that is configured.
 */
export async function iceServers(userId: string, now = Date.now(), fetchFn: typeof fetch = fetch): Promise<IceServer[]> {
  const cf = await cloudflareTurn(fetchFn);
  return cf ?? staticIceServers(userId, now);
}
