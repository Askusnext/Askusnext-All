import { freshAccessToken } from '../api/presence';
import { chatWsUrl } from '../api/chat';

export interface SocketOptions {
  makeSocket?: (url: string) => WebSocket;
  getToken?: () => Promise<string | null>;
  backoffMs?: (attempt: number) => number;
  /** How often a fresh token is sent so the server does not close the socket at the old token's expiry (15 min). */
  renewMs?: number;
  pingMs?: number;
}

export type SocketStatus = 'closed' | 'connecting' | 'ready';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ServerEvent = { type: string; [k: string]: any };
type Handler = (msg: ServerEvent) => void;

/**
 * The live connection of team chat. The token goes in the first message (never the URL), is renewed while the
 * socket is open, and a dropped connection is retried with backoff, except when the server says "not allowed"
 * (4403: Agents and Customers can never use chat). Nothing is queued while closed: a message sent then is lost,
 * and callers get `false` back.
 */
export class ChatSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private generation = 0;
  private wanted = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private renew: ReturnType<typeof setInterval> | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null;
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly statusHandlers = new Set<(s: SocketStatus) => void>();
  private current: SocketStatus = 'closed';

  constructor(private readonly o: SocketOptions = {}) {}

  get status() { return this.current; }

  private setStatus(s: SocketStatus) {
    if (this.current === s) return;
    this.current = s;
    this.statusHandlers.forEach((h) => h(s));
  }

  onStatus(fn: (s: SocketStatus) => void) {
    this.statusHandlers.add(fn);
    return () => { this.statusHandlers.delete(fn); };
  }

  /** Subscribe to one server event type, or '*' for all of them. */
  on(type: string, fn: Handler) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(fn);
    return () => { this.handlers.get(type)?.delete(fn); };
  }

  private emit(msg: ServerEvent) {
    this.handlers.get(msg.type)?.forEach((h) => h(msg));
    this.handlers.get('*')?.forEach((h) => h(msg));
  }

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.attempt = 0;
    void this.connect(++this.generation);
  }

  stop() {
    this.wanted = false;
    this.teardown();
    this.setStatus('closed');
  }

  private teardown() {
    this.generation++;
    if (this.retry) clearTimeout(this.retry);
    if (this.renew) clearInterval(this.renew);
    if (this.pinger) clearInterval(this.pinger);
    this.retry = this.renew = this.pinger = null;
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* already closed */ }
  }

  /** Sends one message if the socket is open and signed in; returns whether it went out. */
  send(msg: Record<string, unknown>): boolean {
    if (this.ws && this.ws.readyState === 1 && this.current === 'ready') {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  private async connect(gen: number) {
    if (gen !== this.generation || !this.wanted) return;
    if (!this.o.makeSocket && typeof WebSocket === 'undefined') return; // server-side render
    this.setStatus('connecting');
    const token = await (this.o.getToken ?? freshAccessToken)().catch(() => null);
    if (gen !== this.generation) return;
    if (!token) return this.scheduleRetry(gen);
    let ws: WebSocket;
    try {
      ws = (this.o.makeSocket ?? ((u) => new WebSocket(u)))(chatWsUrl());
    } catch {
      return this.scheduleRetry(gen);
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
    ws.onmessage = (m) => {
      let msg: ServerEvent;
      try { msg = JSON.parse(String(m.data)); } catch { return; }
      if (typeof msg?.type !== 'string') return;
      if (msg.type === 'ready') {
        this.attempt = 0;
        this.setStatus('ready');
        this.startTimers(gen);
      }
      this.emit(msg);
    };
    ws.onclose = (ev) => {
      if (gen !== this.generation) return;
      this.ws = null;
      if (this.renew) clearInterval(this.renew);
      if (this.pinger) clearInterval(this.pinger);
      this.renew = this.pinger = null;
      this.setStatus('closed');
      this.emit({ type: 'socket:closed', code: ev.code });
      if (ev.code === 4403) { this.wanted = false; return; } // not allowed: never retry
      this.scheduleRetry(gen);
    };
    ws.onerror = () => undefined; // onclose follows and handles the retry
  }

  private startTimers(gen: number) {
    this.renew = setInterval(() => {
      void (this.o.getToken ?? freshAccessToken)().then((t) => {
        if (gen === this.generation && t && this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'auth', token: t }));
      }).catch(() => undefined);
    }, this.o.renewMs ?? 10 * 60_000);
    this.pinger = setInterval(() => {
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ type: 'ping' }));
    }, this.o.pingMs ?? 25_000);
  }

  private scheduleRetry(gen: number) {
    if (gen !== this.generation || !this.wanted) return;
    const wait = (this.o.backoffMs ?? ((n) => Math.min(10_000, 1000 * 2 ** n)))(this.attempt++);
    this.retry = setTimeout(() => void this.connect(gen), wait);
  }
}
