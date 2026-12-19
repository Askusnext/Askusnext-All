import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { RawData, WebSocket, WebSocketServer } from 'ws';
import { PresenceGateway } from '../solutions/presence.gateway';
import { CallRegistry, type CallMode, type CallResult, type Effect } from './chat.calls';
import { ChatBus, ChatService } from './chat.service';

export const CHAT_PATH = '/ws/chat';

const MAX_PER_IP = 200;
/** Handshake messages come in bursts (dozens of network candidates), so this is generous. */
const MAX_MSGS_PER_10S = 600;
const AUTH_TIMEOUT_MS = 5000;
const PING_MS = 10_000;
const DEAD_MS = 30_000;
/** Nobody picked up within this long and the call is logged as missed. */
const RING_MS = 45_000;
const TYPING_GAP_MS = 2000;

interface Conn {
  id: string;
  ws: WebSocket;
  ip: string;
  userId: string | null;
  name: string;
  lastPong: number;
  stamps: number[];
  typingAt: Map<string, number>;
  expiry: NodeJS.Timeout | null;
  authTimer: NodeJS.Timeout | null;
}

/**
 * Live side of team chat: new messages, who is online, typing, and the hand-shake messages that let two or more
 * browsers set up a direct audio/video call (WebRTC). Messages themselves are saved over the normal REST API.
 *
 *  - Credential is the FIRST MESSAGE (never in the URL). The browser re-sends it with a fresh token before the old
 *    one expires; if it does not, the socket closes at expiry.
 *  - Origin must be listed in CORS_ORIGINS. Only the leader API instance serves it (same rule as presence).
 *  - Only Super Admin, Admin and Employee can connect; Agents and Customers are refused.
 */
@Injectable()
export class ChatHub implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger('ChatHub');
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  private readonly conns = new Map<string, Conn>();
  private readonly byUser = new Map<string, Set<string>>();
  private readonly perIp = new Map<string, number>();
  private readonly ringTimers = new Map<string, NodeJS.Timeout>();
  private sweep: NodeJS.Timeout | null = null;
  private server: { off: (e: string, fn: (...a: never[]) => void) => unknown } | null = null;
  private readonly onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => this.upgrade(req, socket, head);
  private readonly onPush = (users: string[], msg: Record<string, unknown>) => this.toUsers(users, msg);

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly jwt: JwtService,
    private readonly chat: ChatService,
    private readonly bus: ChatBus,
    private readonly calls: CallRegistry,
    private readonly leader: PresenceGateway,
  ) {}

  onApplicationBootstrap() {
    const server = this.adapter.httpAdapter?.getHttpServer();
    if (!server) return;
    server.on('upgrade', this.onUpgrade);
    this.server = server;
    this.bus.on('push', this.onPush);
    this.sweep = setInterval(() => this.sweepConnections(), PING_MS);
    this.sweep.unref();
  }

  onModuleDestroy() {
    this.server?.off('upgrade', this.onUpgrade as never);
    this.bus.off('push', this.onPush);
    if (this.sweep) clearInterval(this.sweep);
    this.ringTimers.forEach(clearTimeout);
    for (const c of [...this.conns.values()]) this.close(c, 1001, 'server shutting down');
    this.wss.close();
  }

  isOnline(userId: string) {
    return (this.byUser.get(userId)?.size ?? 0) > 0;
  }

  // ───────────────────────── connections ─────────────────────────

  private allowedOrigin(origin: string | undefined) {
    const list = (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return !!origin && list.includes(origin);
  }

  private upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const path = (req.url ?? '').split('?')[0];
    if (path !== CHAT_PATH) return;
    const reject = (code: number, text: string) => {
      socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (!this.allowedOrigin(req.headers.origin)) return reject(403, 'Forbidden');
    if (!this.leader.isLeader) return reject(503, 'Service Unavailable');
    const ip = req.socket.remoteAddress ?? 'unknown';
    if ((this.perIp.get(ip) ?? 0) >= MAX_PER_IP) return reject(429, 'Too Many Requests');
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws, ip));
  }

  private accept(ws: WebSocket, ip: string) {
    const c: Conn = { id: randomUUID(), ws, ip, userId: null, name: '', lastPong: Date.now(), stamps: [], typingAt: new Map(), expiry: null, authTimer: null };
    this.conns.set(c.id, c);
    this.perIp.set(ip, (this.perIp.get(ip) ?? 0) + 1);
    c.authTimer = setTimeout(() => !c.userId && this.close(c, 4401, 'unauthenticated'), AUTH_TIMEOUT_MS);
    ws.on('message', (data) => void this.onMessage(c, data).catch((e) => { this.log.warn(`message failed: ${(e as Error).message}`); this.close(c, 1011, 'error'); }));
    ws.on('pong', () => { c.lastPong = Date.now(); });
    ws.on('close', () => this.cleanup(c));
    ws.on('error', () => this.cleanup(c));
  }

  private send(c: Conn | undefined, msg: unknown) {
    if (c && c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
  }

  private close(c: Conn, code: number, reason: string) {
    try { c.ws.close(code, reason); } catch { /* already closed */ }
    this.cleanup(c);
  }

  private cleanup(c: Conn) {
    if (!this.conns.delete(c.id)) return;
    if (c.expiry) clearTimeout(c.expiry);
    if (c.authTimer) clearTimeout(c.authTimer);
    const n = (this.perIp.get(c.ip) ?? 1) - 1;
    if (n <= 0) this.perIp.delete(c.ip);
    else this.perIp.set(c.ip, n);
    // Closing the tab or losing the network is hanging up.
    this.apply(this.calls.leave(c.id));
    if (c.userId) {
      const set = this.byUser.get(c.userId);
      set?.delete(c.id);
      if (set && set.size === 0) {
        this.byUser.delete(c.userId);
        this.broadcast({ type: 'presence', userId: c.userId, online: false });
      }
    }
  }

  private sweepConnections() {
    const now = Date.now();
    for (const c of [...this.conns.values()]) {
      if (c.ws.readyState !== WebSocket.OPEN) continue;
      if (now - c.lastPong > DEAD_MS) { c.ws.terminate(); this.cleanup(c); continue; }
      try { c.ws.ping(); } catch { /* closing */ }
    }
  }

  // ───────────────────────── delivery ─────────────────────────

  private toUsers(users: string[], msg: unknown, exceptConn?: string) {
    for (const u of new Set(users)) for (const id of this.byUser.get(u) ?? []) if (id !== exceptConn) this.send(this.conns.get(id), msg);
  }

  private broadcast(msg: unknown) {
    for (const c of this.conns.values()) if (c.userId) this.send(c, msg);
  }

  private deliver(e: Effect) {
    if ('conn' in e.to) this.send(this.conns.get(e.to.conn), e.msg);
    else this.toUsers(e.to.users, e.msg, e.to.exceptConn);
  }

  /** Sends what a call operation produced, starts or stops the no-answer timer, and logs a finished call in the chat. */
  private apply(r: CallResult, c?: Conn) {
    if (!r.ok) {
      if (c && r.error !== 'not-in-call') this.send(c, { type: 'call:error', error: r.error });
      return;
    }
    r.effects.forEach((e) => this.deliver(e));
    if (r.callId && r.effects.some((e) => e.msg.type === 'call:started')) {
      const t = setTimeout(() => { this.ringTimers.delete(r.callId!); this.apply(this.calls.expireUnanswered(r.callId!)); }, RING_MS);
      t.unref();
      this.ringTimers.set(r.callId, t);
    }
    if (r.ended) {
      const t = this.ringTimers.get(r.ended.callId);
      if (t) clearTimeout(t);
      this.ringTimers.delete(r.ended.callId);
      void this.chat.logCall(r.ended).catch((e) => this.log.warn(`could not log call: ${(e as Error).message}`));
    }
  }

  // ───────────────────────── messages from the browser ─────────────────────────

  private async onMessage(c: Conn, data: RawData) {
    const now = Date.now();
    c.stamps = c.stamps.filter((t) => now - t < 10_000);
    c.stamps.push(now);
    if (c.stamps.length > MAX_MSGS_PER_10S) return this.close(c, 4429, 'rate limited');

    let msg: Record<string, unknown>;
    try { msg = JSON.parse(data.toString()); } catch { return this.close(c, 4400, 'bad message'); }
    if (typeof msg !== 'object' || msg === null || typeof msg.type !== 'string') return this.close(c, 4400, 'bad message');

    if (msg.type === 'auth') return this.auth(c, msg.token);
    if (!c.userId) return this.close(c, 4401, 'unauthenticated');
    const userId = c.userId;

    switch (msg.type) {
      case 'ping':
        return this.send(c, { type: 'pong' });
      case 'typing': {
        const id = String(msg.conversationId ?? '');
        if (now - (c.typingAt.get(id) ?? 0) < TYPING_GAP_MS) return;
        c.typingAt.set(id, now);
        if (!(await this.chat.isMember(id, userId).catch(() => false))) return;
        return this.toUsers((await this.chat.memberIds(id)).filter((u) => u !== userId), { type: 'typing', conversationId: id, userId, name: c.name });
      }
      case 'call:start': {
        const mode: CallMode = msg.mode === 'audio' ? 'audio' : 'video';
        const conversationId = String(msg.conversationId ?? '');
        const ctx = await this.chat.callContext(userId, conversationId).catch(() => null);
        if (!ctx) return this.send(c, { type: 'call:error', error: 'not-a-member' });
        return this.apply(this.calls.start({ userId, userName: c.name, connId: c.id, conversationId, memberIds: ctx.memberIds, mode, title: ctx.title, isGroup: ctx.isGroup }), c);
      }
      case 'call:join': {
        const callId = String(msg.callId ?? '');
        const conversationId = this.calls.conversationOf(callId);
        let ctx: { memberIds: string[] } | null = conversationId ? await this.chat.callContext(userId, conversationId).catch(() => null) : null;
        // Added from inside the call: may join the call without being part of the conversation.
        if (!ctx && this.calls.isInvited(callId, userId)) ctx = { memberIds: [userId] };
        if (!ctx) return this.send(c, { type: 'call:error', error: conversationId ? 'not-a-member' : 'no-such-call' });
        return this.apply(this.calls.join({ userId, userName: c.name, connId: c.id, callId, memberIds: ctx.memberIds }), c);
      }
      case 'call:invite': {
        const callId = String(msg.callId ?? '');
        const invitee = String(msg.userId ?? '');
        // Never a call:error here: that ends the call on the inviter's screen.
        const fail = (reason: string) => this.send(c, { type: 'call:invite-failed', callId, userId: invitee, reason });
        if (!(await this.chat.canBeCalled(invitee).catch(() => false))) return fail('not-allowed');
        if (![...this.conns.values()].some((x) => x.userId === invitee)) return fail('offline');
        const r = this.calls.invite({ connId: c.id, callId, userId: invitee });
        if (!r.ok) return fail(r.error);
        this.apply(r);
        setTimeout(() => this.apply(this.calls.expireInvite(callId, invitee)), RING_MS).unref();
        return;
      }
      case 'call:decline':
        return this.apply(this.calls.decline({ userId, connId: c.id, callId: String(msg.callId ?? '') }), c);
      case 'call:leave':
        return this.apply(this.calls.leave(c.id), c);
      case 'call:signal': {
        if (typeof msg.data !== 'object' || msg.data === null) return;
        return this.apply(this.calls.signal({ connId: c.id, callId: String(msg.callId ?? ''), to: String(msg.to ?? ''), data: msg.data }), c);
      }
      case 'call:media':
        return this.apply(this.calls.media({ connId: c.id, callId: String(msg.callId ?? ''), audio: msg.audio !== false, video: msg.video === true, screen: msg.screen === true }), c);
      default:
        return this.close(c, 4400, 'bad message');
    }
  }

  private async auth(c: Conn, token: unknown) {
    if (typeof token !== 'string' || token.length > 4096) return this.close(c, 4400, 'bad message');
    let sub: string; let exp: number;
    try {
      ({ sub, exp } = await this.jwt.verifyAsync<{ sub: string; exp: number }>(token));
    } catch {
      return this.close(c, 4403, 'forbidden'); // same answer whatever the cause
    }
    // A fresh token on an open connection may only extend it for the same person.
    if (c.userId && c.userId !== sub) return this.close(c, 4403, 'forbidden');
    const first = !c.userId;
    if (first) {
      let me;
      try { me = await this.chat.viewer({ id: sub }); } catch { return this.close(c, 4403, 'forbidden'); }
      c.userId = me.id;
      c.name = me.name;
      if (c.authTimer) clearTimeout(c.authTimer);
      c.authTimer = null;
    }
    if (c.expiry) clearTimeout(c.expiry);
    c.expiry = setTimeout(() => this.close(c, 4401, 'token expired'), Math.max(exp * 1000 - Date.now(), 1));
    if (!first) return this.send(c, { type: 'renewed' });

    const wasOnline = this.isOnline(c.userId!);
    if (!this.byUser.has(c.userId!)) this.byUser.set(c.userId!, new Set());
    this.byUser.get(c.userId!)!.add(c.id);
    this.send(c, { type: 'ready', userId: c.userId, online: [...this.byUser.keys()] });
    this.calls.ringingFor(c.userId!).forEach((m) => this.send(c, m));
    if (!wasOnline) this.broadcast({ type: 'presence', userId: c.userId, online: true });
  }
}
