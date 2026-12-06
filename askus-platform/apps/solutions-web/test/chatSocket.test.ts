import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatSocket } from '../src/chat/socket';

class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeSocket.all.push(this); }
  send(d: string) { this.sent.push(JSON.parse(d)); }
  close() { this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  say(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
}

let n = 0;
const make = () => new ChatSocket({ makeSocket: (u) => new FakeSocket(u) as unknown as WebSocket, getToken: async () => `TOKEN${++n}`, backoffMs: () => 1000, renewMs: 60_000, pingMs: 10_000 });
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => { vi.useFakeTimers(); FakeSocket.all = []; n = 0; });
afterEach(() => vi.useRealTimers());

describe('team chat socket', () => {
  it('connects to /ws/chat and sends the token as the FIRST message, never in the URL', async () => {
    const s = make();
    s.start();
    await flush();
    const ws = FakeSocket.all[0];
    expect(ws.url).toMatch(/\/ws\/chat$/);
    expect(ws.url).not.toContain('TOKEN');
    expect(s.status).toBe('connecting');
    ws.open();
    expect(ws.sent).toEqual([{ type: 'auth', token: 'TOKEN1' }]);
    expect(s.send({ type: 'typing' })).toBe(false); // not signed in yet: nothing queued
    ws.say({ type: 'ready', userId: 'u1', online: ['u2'] });
    expect(s.status).toBe('ready');
    expect(s.send({ type: 'typing', conversationId: 'c' })).toBe(true);
    expect(ws.sent[1]).toEqual({ type: 'typing', conversationId: 'c' });
  });

  it('hands events to subscribers by type and to "*"', async () => {
    const s = make();
    const got: string[] = [];
    s.on('message:new', (m) => got.push(`new:${m.message.id}`));
    s.on('*', (m) => got.push(`any:${m.type}`));
    s.start();
    await flush();
    const ws = FakeSocket.all[0];
    ws.open();
    ws.say({ type: 'ready', online: [] });
    ws.say({ type: 'message:new', message: { id: 'm1' } });
    expect(got).toEqual(['any:ready', 'new:m1', 'any:message:new']);
  });

  it('sends a fresh token on the open socket before the old one expires', async () => {
    const s = make();
    const seen: string[] = [];
    s.on('renewed', () => seen.push('renewed'));
    s.start();
    await flush();
    const ws = FakeSocket.all[0];
    ws.open();
    ws.say({ type: 'ready', online: [] });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ws.sent.filter((m) => m.type === 'auth')).toEqual([{ type: 'auth', token: 'TOKEN1' }, { type: 'auth', token: 'TOKEN2' }]);
    ws.say({ type: 'renewed' });
    expect(seen).toEqual(['renewed']);
  });

  it('pings while open', async () => {
    const s = make();
    s.start();
    await flush();
    const ws = FakeSocket.all[0];
    ws.open();
    ws.say({ type: 'ready', online: [] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ws.sent).toContainEqual({ type: 'ping' });
  });

  it('reconnects with backoff after a drop, with a new token', async () => {
    const s = make();
    s.start();
    await flush();
    const first = FakeSocket.all[0];
    first.open();
    first.say({ type: 'ready', online: [] });
    first.drop(1006);
    expect(s.status).toBe('closed');
    expect(FakeSocket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1].open();
    expect(FakeSocket.all[1].sent[0].token).toBe('TOKEN2');
  });

  it('never reconnects after 4403 (not allowed, e.g. an Agent), and stop() ends it for good', async () => {
    const s = make();
    s.start();
    await flush();
    FakeSocket.all[0].open();
    FakeSocket.all[0].drop(4403);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(FakeSocket.all).toHaveLength(1);

    const t = make();
    t.start();
    await flush();
    const ws = FakeSocket.all[1];
    ws.open();
    ws.say({ type: 'ready', online: [] });
    t.stop();
    expect(ws.readyState).toBe(3);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(t.status).toBe('closed');
  });
});
