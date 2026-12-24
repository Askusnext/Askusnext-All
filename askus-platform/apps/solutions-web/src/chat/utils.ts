import type { ChatMessage, Conversation, Person } from '../api/chat';

export const initials = (name: string) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';

/** What a conversation is called for this person: the other person's name in a one-to-one chat. */
export function conversationName(c: Conversation, meId?: string | null): string {
  if (c.kind === 'group') return c.title || 'Group';
  return c.members.find((m) => m.id !== meId)?.name ?? 'Chat';
}

export const otherPerson = (c: Conversation, meId?: string | null): Person | undefined => (c.kind === 'direct' ? c.members.find((m) => m.id !== meId) : undefined);

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m ${String(r).padStart(2, '0')}s` : `${m}m ${String(r).padStart(2, '0')}s`;
}

/** One line for a call entry: "Video call · 12m 03s", "Missed video call"... */
export function callLine(m: ChatMessage, meId?: string | null): string {
  const meta = m.meta;
  if (!meta) return 'Call';
  const kind = meta.mode === 'audio' ? 'Voice call' : 'Video call';
  const mine = meta.startedById === meId;
  if (meta.status === 'missed') return mine ? `${kind} · no answer` : `Missed ${kind.toLowerCase()}`;
  if (meta.status === 'declined') return mine ? `${kind} · declined` : `Declined ${kind.toLowerCase()}`;
  if (meta.status === 'cancelled') return mine ? `${kind} · cancelled` : `Missed ${kind.toLowerCase()}`;
  return `${kind} · ${formatDuration(meta.durationSec)}`;
}

/** The one-line preview of a conversation's last entry. */
export function previewOf(m: ChatMessage | null, meId?: string | null): string {
  if (!m) return 'No messages yet';
  if (m.deleted) return 'Message deleted';
  if (m.kind === 'call') return callLine(m, meId);
  if (m.kind === 'system') return m.body ?? '';
  const who = m.senderId === meId ? 'You: ' : '';
  if (m.attachment) {
    const label = m.attachment.kind === 'image' ? 'Photo' : m.attachment.kind === 'video' ? 'Video' : m.attachment.fileName;
    return `${who}${label}${m.body ? ` · ${m.body}` : ''}`;
  }
  return `${who}${m.body ?? ''}`;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return 'Today';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (sameDay(d, y)) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });

/** Short stamp for the conversation list: time today, otherwise the day. */
export function listStamp(iso: string, now = new Date()): string {
  const d = new Date(iso);
  return sameDay(d, now) ? timeLabel(iso) : dayLabel(iso, now);
}

const PALETTE = ['#5b5fc7', '#0f6cbd', '#038387', '#8764b8', '#c239b3', '#ca5010', '#498205', '#b4009e', '#3a96dd', '#986f0b'];
/** A steady colour per person, so the same name always gets the same avatar. */
export function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name || '?') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

/** The line above a message: the time today, otherwise "Yesterday 4:35 pm" or "Tue, 2 Dec 3:50 pm". */
export function stampLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  return sameDay(d, now) ? timeLabel(iso) : `${dayLabel(iso, now)} ${timeLabel(iso)}`;
}

const EDIT_WINDOW_MS = 60 * 60_000;
const isWritten = (m: ChatMessage) => !m.deleted && (m.kind === 'text' || m.kind === 'file');

/** The one message this person may still edit: their own last one, for an hour. The server applies the same rule. */
export function editableId(messages: ChatMessage[], meId: string | null, now = Date.now()): string | null {
  const last = messages.filter((m) => m.senderId === meId && isWritten(m)).at(-1);
  return last && now - new Date(last.createdAt).getTime() < EDIT_WINDOW_MS ? last.id : null;
}

export interface Receipt { seen: boolean; label: string; names: string[] }

/** What to show under this person's messages: "Seen" under the newest one someone has read, "Sent" under the newest if nobody has. */
export function receipts(messages: ChatMessage[], c: Pick<Conversation, 'kind' | 'members' | 'reads'>, meId: string | null): Record<string, Receipt> {
  const others = c.members.filter((p) => p.id !== meId);
  if (!c.reads || !others.length) return {};
  const mine = messages.filter((m) => m.senderId === meId && isWritten(m)).reverse();
  const out: Record<string, Receipt> = {};
  for (const m of mine) {
    const by = others.filter((p) => (c.reads![p.id] ?? '') >= m.createdAt);
    if (by.length) {
      const label = c.kind === 'direct' ? 'Seen' : by.length === others.length ? 'Seen by everyone' : `Seen by ${by.length} of ${others.length}`;
      out[m.id] = { seen: true, label, names: by.map((p) => p.name) };
      break;
    }
    if (m === mine[0]) out[m.id] = { seen: false, label: 'Sent', names: [] };
  }
  return out;
}
