import { BASE, STAFF_KEYS, authFetch } from './session';

/** Team chat for staff (Super Admin, Admin, Employee). Shapes mirror backend/askus-api/src/chat/chat.service.ts. */
export type ChatRole = 'SuperAdmin' | 'Admin' | 'Employee';
export interface Person { id: string; name: string; role: ChatRole | string }
export type AttachmentKind = 'image' | 'video' | 'file';
export interface AttachmentView { fileName: string; size: number; contentType: string; kind: AttachmentKind }
export interface CallMeta { mode: 'audio' | 'video'; status: 'ended' | 'missed' | 'declined' | 'cancelled'; durationSec: number; startedById: string }
export interface ChatMessage {
  id: string; conversationId: string; senderId: string | null; senderName: string;
  kind: 'text' | 'file' | 'call' | 'system'; body: string | null; attachment: AttachmentView | null; meta: CallMeta | null;
  createdAt: string; deleted: boolean; editedAt?: string | null;
}
export interface ActiveCall { callId: string; mode: 'audio' | 'video'; participantIds: string[]; startedById: string }
export interface Conversation {
  id: string; kind: 'direct' | 'group'; title: string | null; createdById: string; members: Person[];
  lastMessage: ChatMessage | null; unread: number; lastMessageAt: string; activeCall: ActiveCall | null;
  /** When each member last read it, by user id. */
  reads?: Record<string, string>;
}
export interface IceServer { urls: string | string[]; username?: string; credential?: string }

// ── files ──────────────────────────────────────────────────────────────────

const MB = 1024 * 1024;
interface TypeRule { mime: string; kind: AttachmentKind; maxMb: number; label: string }
/** Mirrors ATTACHMENT_TYPES in the backend (chat.access.ts); the server checks again. */
export const ATTACHMENT_EXT: Record<string, TypeRule> = {
  jpg: { mime: 'image/jpeg', kind: 'image', maxMb: 15, label: 'picture' },
  jpeg: { mime: 'image/jpeg', kind: 'image', maxMb: 15, label: 'picture' },
  png: { mime: 'image/png', kind: 'image', maxMb: 15, label: 'picture' },
  webp: { mime: 'image/webp', kind: 'image', maxMb: 15, label: 'picture' },
  gif: { mime: 'image/gif', kind: 'image', maxMb: 15, label: 'picture' },
  mp4: { mime: 'video/mp4', kind: 'video', maxMb: 100, label: 'video' },
  webm: { mime: 'video/webm', kind: 'video', maxMb: 100, label: 'video' },
  mov: { mime: 'video/quicktime', kind: 'video', maxMb: 100, label: 'video' },
  pdf: { mime: 'application/pdf', kind: 'file', maxMb: 25, label: 'document' },
  doc: { mime: 'application/msword', kind: 'file', maxMb: 25, label: 'document' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'file', maxMb: 25, label: 'document' },
};
const BY_MIME = new Map(Object.values(ATTACHMENT_EXT).map((r) => [r.mime, r] as const));
export const ATTACH_ACCEPT = Object.keys(ATTACHMENT_EXT).map((e) => `.${e}`).join(',');

/** The content type to send for a file: the browser's own when it is an allowed one, else from the extension. */
export function attachmentMime(file: Pick<File, 'name' | 'type'>): string | null {
  if (BY_MIME.has(file.type)) return file.type;
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  return ATTACHMENT_EXT[ext]?.mime ?? null;
}

/** Why a file cannot be shared, or null when it is fine. Checked again by the server; this only saves a wasted upload. */
export function checkAttachment(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  const mime = attachmentMime(file);
  const rule = mime ? BY_MIME.get(mime) : undefined;
  if (!rule) return 'Only pictures (JPG, PNG, WebP, GIF), videos (MP4, WebM, MOV), PDF and Word files can be shared.';
  if (!file.size) return `${file.name} is empty.`;
  if (file.size > rule.maxMb * MB) return `${file.name} is larger than ${rule.maxMb} MB (the limit for a ${rule.label}).`;
  return null;
}

export const formatBytes = (n?: number | null) => {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < MB) return `${Math.round(n / 1024)} KB`;
  return `${(n / MB).toFixed(1)} MB`;
};

// ── REST ───────────────────────────────────────────────────────────────────

const qs = (p: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams(Object.entries(p).filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== '').map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : '';
};

export interface SentAttachment { key: string; fileName: string; size: number; contentType: string }

/** PUT the file straight to its signed link, with progress. */
function putFile(url: string, file: File, contentType: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('Upload failed. Please try again.')));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.send(file);
  });
}

export const chatApi = {
  people: (q?: string) => authFetch<Person[]>(STAFF_KEYS, `/chat/people${qs({ q })}`),
  iceServers: () => authFetch<{ iceServers: IceServer[] }>(STAFF_KEYS, '/chat/ice-servers').then((r) => r.iceServers),
  conversations: () => authFetch<Conversation[]>(STAFF_KEYS, '/chat/conversations'),
  openDirect: (userId: string) => authFetch<Conversation>(STAFF_KEYS, '/chat/conversations', { method: 'POST', body: { kind: 'direct', userId } }),
  createGroup: (title: string, memberIds: string[]) => authFetch<Conversation>(STAFF_KEYS, '/chat/conversations', { method: 'POST', body: { kind: 'group', title, memberIds } }),
  rename: (id: string, title: string) => authFetch<Conversation>(STAFF_KEYS, `/chat/conversations/${id}`, { method: 'PATCH', body: { title } }),
  addMembers: (id: string, userIds: string[]) => authFetch<Conversation>(STAFF_KEYS, `/chat/conversations/${id}/members`, { method: 'POST', body: { userIds } }),
  removeMember: (id: string, userId: string) => authFetch<{ ok: boolean }>(STAFF_KEYS, `/chat/conversations/${id}/members/${userId}`, { method: 'DELETE' }),
  search: (id: string, q: string) => authFetch<{ messages: ChatMessage[] }>(STAFF_KEYS, `/chat/conversations/${id}/search${qs({ q })}`),
  history: (id: string, before?: string, limit = 40) =>
    authFetch<{ messages: ChatMessage[]; hasMore: boolean }>(STAFF_KEYS, `/chat/conversations/${id}/messages${qs({ before, limit })}`),
  send: (id: string, body: { body?: string; attachment?: SentAttachment }) =>
    authFetch<ChatMessage>(STAFF_KEYS, `/chat/conversations/${id}/messages`, { method: 'POST', body }),
  markRead: (id: string) => authFetch<{ ok: boolean }>(STAFF_KEYS, `/chat/conversations/${id}/read`, { method: 'POST' }),
  editMessage: (id: string, body: string) => authFetch<ChatMessage>(STAFF_KEYS, `/chat/messages/${id}`, { method: 'PATCH', body: { body } }),
  deleteMessage: (id: string) => authFetch<{ ok: boolean }>(STAFF_KEYS, `/chat/messages/${id}`, { method: 'DELETE' }),
  attachmentUrl: (messageId: string) => authFetch<{ url: string }>(STAFF_KEYS, `/chat/messages/${messageId}/attachment-url`).then((r) => r.url),
};

/** Steps 1 and 2 of sharing a file: ask for a signed link, then upload straight to it. Returns what step 3 (sending the message) needs. */
export async function uploadAttachment(conversationId: string, file: File, onProgress?: (pct: number) => void): Promise<SentAttachment> {
  const problem = checkAttachment(file);
  if (problem) throw new Error(problem);
  const contentType = attachmentMime(file)!;
  const { key, uploadUrl } = await authFetch<{ key: string; uploadUrl: string }>(STAFF_KEYS, `/chat/conversations/${conversationId}/attachments/upload-url`, { method: 'POST', body: { contentType, size: file.size } });
  await putFile(uploadUrl, file, contentType, onProgress);
  return { key, fileName: file.name, size: file.size, contentType };
}

/** All three steps: upload, then post the message that carries it (with an optional caption). */
export async function sendFile(conversationId: string, file: File, body?: string, onProgress?: (pct: number) => void) {
  const attachment = await uploadAttachment(conversationId, file, onProgress);
  return chatApi.send(conversationId, { body: body?.trim() || undefined, attachment });
}

export const chatWsUrl = () => `${BASE.replace(/^http/, 'ws').replace(/\/api\/?$/, '')}/ws/chat`;
