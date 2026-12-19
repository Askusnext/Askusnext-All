import { randomUUID } from 'crypto';
import { MAX_CALL_PARTICIPANTS } from './chat.access';

/**
 * The state of live calls, kept free of sockets and the database so the rules can be tested on their own.
 * It never sends anything: every operation returns the messages to deliver ("effects") and, when a call
 * finishes, a summary for the chat log. The sound and picture themselves travel directly between browsers
 * (WebRTC); the server only introduces people and relays their handshake.
 */
export type CallMode = 'audio' | 'video';
export type EndStatus = 'ended' | 'missed' | 'declined' | 'cancelled';

/** `conn` is one browser connection; `users` is every connection of those people. */
export type Target = { conn: string } | { users: string[]; exceptConn?: string };
export interface Effect { to: Target; msg: Record<string, unknown> }

export interface EndedCall { callId: string; conversationId: string; mode: CallMode; startedById: string; status: EndStatus; durationSec: number }
export type CallResult = { ok: true; effects: Effect[]; ended?: EndedCall; callId?: string } | { ok: false; error: CallError };
export type CallError = 'not-a-member' | 'already-in-call' | 'no-such-call' | 'call-full' | 'not-in-call';

interface Call {
  id: string;
  conversationId: string;
  mode: CallMode;
  startedById: string;
  startedByName: string;
  title: string | null;
  isGroup: boolean;
  memberIds: string[];
  joined: Map<string, string>; // userId -> connId
  declined: Set<string>;
  /** People added to a running call who are still being rung. */
  invited: Set<string>;
  names: Map<string, string>;
  startedAt: number;
  answeredAt: number | null;
}

export interface ActiveCallInfo { callId: string; mode: CallMode; participantIds: string[]; startedById: string }

export class CallRegistry {
  private readonly calls = new Map<string, Call>();
  private readonly byConversation = new Map<string, string>();
  private readonly byConn = new Map<string, string>();

  constructor(private readonly now: () => number = Date.now, private readonly newId: () => string = randomUUID) {}

  get size() { return this.calls.size; }

  private userBusy(userId: string) {
    for (const c of this.calls.values()) if (c.joined.has(userId)) return true;
    return false;
  }

  activeFor(conversationId: string): ActiveCallInfo | null {
    const c = this.calls.get(this.byConversation.get(conversationId) ?? '');
    return c ? { callId: c.id, mode: c.mode, participantIds: [...c.joined.keys()], startedById: c.startedById } : null;
  }

  conversationOf(callId: string) { return this.calls.get(callId)?.conversationId ?? null; }

  /** The call a connection is currently in, if any. */
  callOfConn(connId: string) { return this.byConn.get(connId) ?? null; }

  start(a: { userId: string; userName: string; connId: string; conversationId: string; memberIds: string[]; mode: CallMode; title: string | null; isGroup: boolean }): CallResult {
    if (!a.memberIds.includes(a.userId)) return { ok: false, error: 'not-a-member' };
    // A conversation has one call at a time: starting one while it is already running joins it.
    const running = this.byConversation.get(a.conversationId);
    if (running) return this.join({ userId: a.userId, connId: a.connId, callId: running, memberIds: a.memberIds });
    if (this.userBusy(a.userId)) return { ok: false, error: 'already-in-call' };

    const call: Call = {
      id: this.newId(), conversationId: a.conversationId, mode: a.mode, startedById: a.userId, startedByName: a.userName,
      title: a.title, isGroup: a.isGroup, memberIds: [...a.memberIds], joined: new Map([[a.userId, a.connId]]),
      declined: new Set(), invited: new Set(), names: new Map([[a.userId, a.userName]]), startedAt: this.now(), answeredAt: null,
    };
    this.calls.set(call.id, call);
    this.byConversation.set(call.conversationId, call.id);
    this.byConn.set(a.connId, call.id);
    const others = call.memberIds.filter((id) => id !== a.userId);
    return {
      ok: true, callId: call.id,
      effects: [
        { to: { conn: a.connId }, msg: { type: 'call:started', callId: call.id, conversationId: call.conversationId, mode: call.mode, peers: [] } },
        ...(others.length ? [{ to: { users: others }, msg: { type: 'call:incoming', callId: call.id, conversationId: call.conversationId, mode: call.mode, from: { id: a.userId, name: a.userName }, title: call.title, isGroup: call.isGroup } }] : []),
      ],
    };
  }

  /** Rings someone new into a running call. Only a person in the call can do it; it gives no access to the chat itself. */
  invite(a: { connId: string; callId: string; userId: string }): CallResult {
    const call = this.calls.get(a.callId);
    if (!call || this.byConn.get(a.connId) !== call.id) return { ok: false, error: 'not-in-call' };
    const from = [...call.joined.entries()].find(([, c]) => c === a.connId)?.[0];
    if (!from) return { ok: false, error: 'not-in-call' };
    if (call.joined.has(a.userId) || this.userBusy(a.userId)) return { ok: false, error: 'already-in-call' };
    if (call.joined.size >= MAX_CALL_PARTICIPANTS) return { ok: false, error: 'call-full' };
    call.invited.add(a.userId);
    call.declined.delete(a.userId);
    if (!call.memberIds.includes(a.userId)) call.memberIds.push(a.userId);
    return {
      ok: true, callId: call.id,
      effects: [
        { to: { users: [a.userId] }, msg: { type: 'call:incoming', callId: call.id, conversationId: call.conversationId, mode: call.mode, from: { id: from, name: call.names.get(from) }, title: call.title, isGroup: true } },
        { to: { conn: a.connId }, msg: { type: 'call:invited', callId: call.id, userId: a.userId } },
      ],
    };
  }

  /** Calls still ringing this person, for a browser that connects (or reconnects) after the ring went out. */
  ringingFor(userId: string): Record<string, unknown>[] {
    if (this.userBusy(userId)) return [];
    return [...this.calls.values()]
      .filter((c) => c.memberIds.includes(userId) && !c.declined.has(userId) && (!c.answeredAt || c.invited.has(userId)))
      .map((c) => ({ type: 'call:incoming', callId: c.id, conversationId: c.conversationId, mode: c.mode, from: { id: c.startedById, name: c.startedByName }, title: c.title, isGroup: c.isGroup }));
  }

  isInvited(callId: string, userId: string) { return this.calls.get(callId)?.invited.has(userId) ?? false; }

  /** An added person did not pick up in time: stop ringing them and tell those in the call. The call carries on. */
  expireInvite(callId: string, userId: string): CallResult {
    const call = this.calls.get(callId);
    if (!call || !call.invited.has(userId) || call.joined.has(userId) || call.declined.has(userId)) return { ok: false, error: 'no-such-call' };
    call.invited.delete(userId);
    return {
      ok: true, callId: call.id,
      effects: [
        { to: { users: [userId] }, msg: { type: 'call:handled', callId: call.id } },
        ...[...call.joined.values()].map((conn): Effect => ({ to: { conn }, msg: { type: 'call:no-answer', callId: call.id, userId } })),
      ],
    };
  }

  join(a: { userId: string; userName?: string; connId: string; callId: string; memberIds: string[] }): CallResult {
    const call = this.calls.get(a.callId);
    if (!call) return { ok: false, error: 'no-such-call' };
    if (!a.memberIds.includes(a.userId)) return { ok: false, error: 'not-a-member' };
    if (call.joined.has(a.userId) || this.userBusy(a.userId)) return { ok: false, error: 'already-in-call' };
    if (call.joined.size >= MAX_CALL_PARTICIPANTS) return { ok: false, error: 'call-full' };

    const peers = [...call.joined.keys()];
    const peerConns = [...call.joined.values()];
    call.joined.set(a.userId, a.connId);
    call.memberIds = [...new Set([...call.memberIds, ...a.memberIds])];
    call.declined.delete(a.userId);
    call.invited.delete(a.userId);
    if (a.userName) call.names.set(a.userId, a.userName);
    if (!call.answeredAt && call.joined.size >= 2) call.answeredAt = this.now();
    this.byConn.set(a.connId, call.id);
    return {
      ok: true, callId: call.id,
      effects: [
        { to: { conn: a.connId }, msg: { type: 'call:joined', callId: call.id, conversationId: call.conversationId, mode: call.mode, peers, names: Object.fromEntries(call.names) } },
        ...peerConns.map((conn): Effect => ({ to: { conn }, msg: { type: 'call:peer-joined', callId: call.id, userId: a.userId, name: a.userName } })),
        // The same person's other browsers stop ringing.
        { to: { users: [a.userId], exceptConn: a.connId }, msg: { type: 'call:handled', callId: call.id } },
      ],
    };
  }

  decline(a: { userId: string; connId: string; callId: string }): CallResult {
    const call = this.calls.get(a.callId);
    if (!call) return { ok: false, error: 'no-such-call' };
    if (!call.memberIds.includes(a.userId)) return { ok: false, error: 'not-a-member' };
    if (call.joined.has(a.userId)) return { ok: false, error: 'already-in-call' };
    call.declined.add(a.userId);
    const effects: Effect[] = [
      ...[...call.joined.values()].map((conn): Effect => ({ to: { conn }, msg: { type: 'call:declined', callId: call.id, userId: a.userId } })),
      { to: { users: [a.userId] }, msg: { type: 'call:handled', callId: call.id } },
    ];
    const stillRinging = call.memberIds.filter((id) => !call.joined.has(id) && !call.declined.has(id));
    if (!call.answeredAt && stillRinging.length === 0) return this.end(call, 'declined', effects);
    return { ok: true, effects, callId: call.id };
  }

  /** A person leaves (hangs up, or their connection dropped). Ends the call when it can no longer go on. */
  leave(connId: string): CallResult {
    const callId = this.byConn.get(connId);
    const call = callId ? this.calls.get(callId) : undefined;
    this.byConn.delete(connId);
    if (!call) return { ok: false, error: 'not-in-call' };
    const userId = [...call.joined.entries()].find(([, c]) => c === connId)?.[0];
    if (!userId) return { ok: false, error: 'not-in-call' };
    call.joined.delete(userId);
    const effects: Effect[] = [...call.joined.values()].map((conn): Effect => ({ to: { conn }, msg: { type: 'call:peer-left', callId: call.id, userId } }));
    if (call.joined.size === 0) return this.end(call, call.answeredAt ? 'ended' : 'cancelled', effects);
    // Once it has been answered, one person left on their own is not a call any more.
    if (call.answeredAt && call.joined.size === 1) return this.end(call, 'ended', effects);
    return { ok: true, effects, callId: call.id };
  }

  /** Nobody picked up in time. */
  expireUnanswered(callId: string): CallResult {
    const call = this.calls.get(callId);
    if (!call || call.answeredAt) return { ok: false, error: 'no-such-call' };
    return this.end(call, 'missed', []);
  }

  /** Relays one handshake message (offer, answer or network candidate) to the other person in the call. */
  signal(a: { connId: string; callId: string; to: string; data: unknown }): CallResult {
    const call = this.calls.get(a.callId);
    if (!call || this.byConn.get(a.connId) !== call.id) return { ok: false, error: 'not-in-call' };
    const from = [...call.joined.entries()].find(([, c]) => c === a.connId)?.[0];
    const target = call.joined.get(a.to);
    if (!from || !target || from === a.to) return { ok: false, error: 'not-in-call' };
    return { ok: true, effects: [{ to: { conn: target }, msg: { type: 'call:signal', callId: call.id, from, data: a.data } }] };
  }

  /** Tells the others the mic or camera was switched off or on. */
  media(a: { connId: string; callId: string; audio: boolean; video: boolean; screen?: boolean }): CallResult {
    const call = this.calls.get(a.callId);
    if (!call || this.byConn.get(a.connId) !== call.id) return { ok: false, error: 'not-in-call' };
    const from = [...call.joined.entries()].find(([, c]) => c === a.connId)?.[0];
    if (!from) return { ok: false, error: 'not-in-call' };
    return { ok: true, effects: [...call.joined.values()].filter((c) => c !== a.connId).map((conn): Effect => ({ to: { conn }, msg: { type: 'call:media', callId: call.id, userId: from, audio: a.audio, video: a.video, ...(a.screen ? { screen: true } : {}) } })) };
  }

  private end(call: Call, status: EndStatus, before: Effect[]): CallResult {
    this.calls.delete(call.id);
    if (this.byConversation.get(call.conversationId) === call.id) this.byConversation.delete(call.conversationId);
    for (const conn of call.joined.values()) this.byConn.delete(conn);
    const durationSec = call.answeredAt ? Math.max(0, Math.round((this.now() - call.answeredAt) / 1000)) : 0;
    const ended: EndedCall = { callId: call.id, conversationId: call.conversationId, mode: call.mode, startedById: call.startedById, status, durationSec };
    return {
      ok: true, callId: call.id, ended,
      effects: [...before, { to: { users: call.memberIds }, msg: { type: 'call:ended', callId: call.id, conversationId: call.conversationId, status, durationSec } }],
    };
  }
}
