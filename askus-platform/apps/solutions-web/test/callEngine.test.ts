import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CallEngine, mediaProblem } from '../src/chat/call';

class FakeTrack { enabled = true; stopped = false; constructor(public kind: 'audio' | 'video') {} stop() { this.stopped = true; } }
class FakeStream {
  tracks: FakeTrack[];
  constructor(kinds: ('audio' | 'video')[]) { this.tracks = kinds.map((k) => new FakeTrack(k)); }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
}
class FakePC {
  static all: FakePC[] = [];
  tracks: FakeTrack[] = [];
  localDescription: any = null;
  remote: any[] = [];
  ice: any[] = [];
  closed = false;
  connectionState = 'new';
  onicecandidate: any = null; ontrack: any = null; onconnectionstatechange: any = null;
  constructor(public config: any) { FakePC.all.push(this); }
  addTrack(t: FakeTrack) { this.tracks.push(t); }
  async createOffer() { return { type: 'offer', sdp: 'offer-sdp' }; }
  async createAnswer() { return { type: 'answer', sdp: 'answer-sdp' }; }
  async setLocalDescription(d: any) { this.localDescription = d; }
  async setRemoteDescription(d: any) { this.remote.push(d); }
  async addIceCandidate(c: any) { this.ice.push(c); }
  close() { this.closed = true; }
}

function fakeSocket() {
  const handlers = new Map<string, ((m: any) => void)[]>();
  const statusHandlers: ((s: any) => void)[] = [];
  return {
    sent: [] as any[],
    online: true,
    send(msg: any) { if (!this.online) return false; this.sent.push(msg); return true; },
    on(type: string, fn: (m: any) => void) { handlers.set(type, [...(handlers.get(type) ?? []), fn]); return () => undefined; },
    onStatus(fn: (s: any) => void) { statusHandlers.push(fn); return () => undefined; },
    emit(type: string, msg: Record<string, unknown> = {}) { (handlers.get(type) ?? []).forEach((h) => h({ type, ...msg })); },
    status(s: string) { statusHandlers.forEach((h) => h(s)); },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const names: Record<string, string> = { u1: 'Asha', u2: 'Bala', u3: 'Chitra' };

function setup(gum?: (c: any) => Promise<any>) {
  FakePC.all = [];
  const socket = fakeSocket();
  const getUserMedia = vi.fn(gum ?? (async (c: any) => new FakeStream(c.video ? ['audio', 'video'] : ['audio'])));
  const engine = new CallEngine({
    socket, me: () => ({ id: 'u1', name: 'Asha' }), nameOf: (id) => names[id] ?? 'Someone',
    getIceServers: async () => [{ urls: 'stun:x' }],
    createPeer: (c) => new FakePC(c) as unknown as RTCPeerConnection,
    getUserMedia: getUserMedia as never,
  });
  return { socket, engine, getUserMedia };
}

beforeEach(() => { FakePC.all = []; });

describe('starting a call', () => {
  it('asks for mic+camera for a video call, tells the server, and waits for the other person', async () => {
    const { socket, engine, getUserMedia } = setup();
    await engine.start('c1', 'video', { title: 'Bala', isGroup: false });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: true });
    expect(socket.sent).toEqual([{ type: 'call:start', conversationId: 'c1', mode: 'video' }]);
    expect(engine.getState().phase).toBe('calling');
    socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    expect(engine.getState().callId).toBe('k1');
    // The other person joins: they will send the offer, we only wait.
    socket.emit('call:peer-joined', { callId: 'k1', userId: 'u2' });
    expect(engine.getState().phase).toBe('in-call');
    expect(engine.getState().participants.map((p) => p.name)).toEqual(['Bala']);
    expect(FakePC.all).toHaveLength(0);
  });

  it('a voice call asks for the microphone only', async () => {
    const { engine, getUserMedia } = setup();
    await engine.start('c1', 'audio');
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    expect(engine.getState().cameraOn).toBe(false);
  });

  it('answers the joiner\'s offer, then adds the network candidates that follow', async () => {
    const { socket, engine } = setup();
    await engine.start('c1', 'video');
    socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    socket.emit('call:peer-joined', { callId: 'k1', userId: 'u2' });
    socket.emit('call:signal', { callId: 'k1', from: 'u2', data: { sdp: { type: 'offer', sdp: 'o' } } });
    await flush();
    const pc = FakePC.all[0];
    expect(pc.remote).toEqual([{ type: 'offer', sdp: 'o' }]);
    expect(pc.tracks).toHaveLength(2);
    expect(socket.sent.at(-1)).toMatchObject({ type: 'call:signal', callId: 'k1', to: 'u2', data: { sdp: { type: 'answer' } } });
    socket.emit('call:signal', { callId: 'k1', from: 'u2', data: { candidate: { candidate: 'c1' } } });
    await flush();
    expect(pc.ice).toEqual([{ candidate: 'c1' }]);
  });

  it('keeps candidates that arrive right behind the offer, while the connection is still being set up', async () => {
    const { socket, engine } = setup();
    await engine.start('c1', 'audio');
    socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    socket.emit('call:peer-joined', { callId: 'k1', userId: 'u2' });
    socket.emit('call:signal', { callId: 'k1', from: 'u2', data: { sdp: { type: 'offer', sdp: 'o' } } });
    socket.emit('call:signal', { callId: 'k1', from: 'u2', data: { candidate: { candidate: 'c1' } } });
    socket.emit('call:signal', { callId: 'k1', from: 'u2', data: { candidate: { candidate: 'c2' } } });
    await flush();
    expect(FakePC.all).toHaveLength(1);
    expect(FakePC.all[0].ice).toEqual([{ candidate: 'c1' }, { candidate: 'c2' }]);
  });

  it('does not ring for a microphone that is blocked: friendly error, nothing sent, back to idle', async () => {
    const { socket, engine } = setup(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); });
    await engine.start('c1', 'video');
    expect(socket.sent).toEqual([]);
    expect(engine.getState().phase).toBe('idle');
    expect(engine.getState().error).toMatch(/Allow the microphone and camera/);
  });

  it('with no camera it carries on with audio only and says so', async () => {
    let first = true;
    const { socket, engine, getUserMedia } = setup(async (c) => {
      if (c.video && first) { first = false; throw Object.assign(new Error('x'), { name: 'NotFoundError' }); }
      return new FakeStream(['audio']);
    });
    await engine.start('c1', 'video');
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(socket.sent).toEqual([{ type: 'call:start', conversationId: 'c1', mode: 'audio' }]);
    expect(engine.getState().notice).toMatch(/audio only/);
  });
});

describe('answering a call', () => {
  it('rings, then joining sends offers to everyone already in the call', async () => {
    const { socket, engine, getUserMedia } = setup();
    socket.emit('call:incoming', { callId: 'k9', conversationId: 'c9', mode: 'video', from: { id: 'u2', name: 'Bala' }, title: 'Ops', isGroup: true });
    expect(engine.getState()).toMatchObject({ phase: 'ringing-in', callId: 'k9', isGroup: true, from: { id: 'u2', name: 'Bala' } });
    await engine.accept('audio'); // audio only for a video call
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    expect(socket.sent).toEqual([{ type: 'call:join', callId: 'k9' }]);
    socket.emit('call:joined', { callId: 'k9', conversationId: 'c9', mode: 'video', peers: ['u2', 'u3'] });
    await flush();
    expect(engine.getState().phase).toBe('in-call');
    expect(FakePC.all).toHaveLength(2);
    const offers = socket.sent.filter((m) => m.type === 'call:signal');
    expect(offers.map((m) => [m.to, m.data.sdp.type])).toEqual([['u2', 'offer'], ['u3', 'offer']]);
    expect(FakePC.all[0].config.iceServers).toEqual([{ urls: 'stun:x' }]);
  });

  it('applies an answer and queues candidates that arrive before it', async () => {
    const { socket, engine } = setup();
    socket.emit('call:incoming', { callId: 'k9', conversationId: 'c9', mode: 'audio', from: { id: 'u2', name: 'Bala' } });
    await engine.accept();
    socket.emit('call:joined', { callId: 'k9', conversationId: 'c9', mode: 'audio', peers: ['u2'] });
    await flush();
    const pc = FakePC.all[0];
    socket.emit('call:signal', { callId: 'k9', from: 'u2', data: { candidate: { candidate: 'early' } } });
    await flush();
    expect(pc.ice).toEqual([]);
    socket.emit('call:signal', { callId: 'k9', from: 'u2', data: { sdp: { type: 'answer', sdp: 'a' } } });
    await flush();
    expect(pc.remote).toEqual([{ type: 'answer', sdp: 'a' }]);
    expect(pc.ice).toEqual([{ candidate: 'early' }]);
  });

  it('declining tells the server and stops ringing; being answered elsewhere only stops ringing', async () => {
    const a = setup();
    a.socket.emit('call:incoming', { callId: 'k1', conversationId: 'c', mode: 'audio', from: { id: 'u2', name: 'Bala' } });
    a.engine.decline();
    expect(a.socket.sent).toEqual([{ type: 'call:decline', callId: 'k1' }]);
    expect(a.engine.getState().phase).toBe('idle');

    const b = setup();
    b.socket.emit('call:incoming', { callId: 'k2', conversationId: 'c', mode: 'audio', from: { id: 'u2', name: 'Bala' } });
    b.socket.emit('call:handled', { callId: 'k2' });
    expect(b.engine.getState().phase).toBe('idle');
    expect(b.socket.sent).toEqual([]);
  });

  it('ignores a second incoming call while busy', async () => {
    const { socket, engine } = setup();
    socket.emit('call:incoming', { callId: 'k1', conversationId: 'c', mode: 'audio', from: { id: 'u2', name: 'Bala' } });
    socket.emit('call:incoming', { callId: 'k2', conversationId: 'c2', mode: 'audio', from: { id: 'u3', name: 'Chitra' } });
    expect(engine.getState().callId).toBe('k1');
  });
});

describe('during and after a call', () => {
  async function inCall() {
    const ctx = setup();
    await ctx.engine.start('c1', 'video');
    ctx.socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    ctx.socket.emit('call:peer-joined', { callId: 'k1', userId: 'u2' });
    ctx.socket.emit('call:signal', { callId: 'k1', from: 'u2', data: { sdp: { type: 'offer', sdp: 'o' } } });
    await flush();
    return ctx;
  }

  it('shows when someone mutes and sends our own mute', async () => {
    const { socket, engine } = await inCall();
    socket.emit('call:media', { callId: 'k1', userId: 'u2', audio: false, video: true });
    expect(engine.getState().participants[0]).toMatchObject({ audio: false, video: true });
    engine.toggleMic();
    expect(engine.getState().micOn).toBe(false);
    expect(socket.sent.at(-1)).toEqual({ type: 'call:media', callId: 'k1', audio: false, video: true });
    engine.toggleCamera();
    expect(socket.sent.at(-1)).toEqual({ type: 'call:media', callId: 'k1', audio: false, video: false });
  });

  it('closes a person\'s connection when they leave', async () => {
    const { socket, engine } = await inCall();
    const pc = FakePC.all[0];
    socket.emit('call:peer-left', { callId: 'k1', userId: 'u2' });
    expect(pc.closed).toBe(true);
    expect(engine.getState().participants).toEqual([]);
  });

  it('hang up tells the server and releases the microphone and camera', async () => {
    const { socket, engine } = await inCall();
    const tracks = engine.getState().localStream!.getTracks() as unknown as FakeTrack[];
    engine.hangup();
    expect(socket.sent.at(-1)).toEqual({ type: 'call:leave', callId: 'k1' });
    expect(tracks.every((t) => t.stopped)).toBe(true);
    expect(FakePC.all[0].closed).toBe(true);
    expect(engine.getState().phase).toBe('idle');
  });

  it('tells whoever joins how things stand: muted before they answered, or in the call without a camera', async () => {
    const caller = setup();
    await caller.engine.start('c1', 'audio');
    caller.socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    caller.engine.toggleMic();
    caller.socket.sent.length = 0;
    caller.socket.emit('call:peer-joined', { callId: 'k1', userId: 'u2' });
    expect(caller.socket.sent).toEqual([{ type: 'call:media', callId: 'k1', audio: false, video: false }]);

    const joiner = setup();
    joiner.socket.emit('call:incoming', { callId: 'k9', conversationId: 'c9', mode: 'video', from: { id: 'u2', name: 'Bala' } });
    await joiner.engine.accept('audio');
    joiner.socket.emit('call:joined', { callId: 'k9', conversationId: 'c9', mode: 'video', peers: ['u2'] });
    expect(joiner.socket.sent).toContainEqual({ type: 'call:media', callId: 'k9', audio: true, video: false });
  });

  it('call:ended from the server cleans everything up, and a missed call says so', async () => {
    const { socket, engine } = setup();
    await engine.start('c1', 'audio');
    socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    socket.emit('call:ended', { callId: 'k1', status: 'missed', durationSec: 0 });
    expect(engine.getState()).toMatchObject({ phase: 'idle', notice: 'Nobody answered.' });
  });

  it('losing the connection ends the call', async () => {
    const { socket, engine } = await inCall();
    socket.status('closed');
    expect(engine.getState().phase).toBe('idle');
    expect(engine.getState().notice).toMatch(/connection was lost/);
  });

  it('notes who declined', async () => {
    const { socket, engine } = setup();
    await engine.start('c1', 'audio');
    socket.emit('call:started', { callId: 'k1', conversationId: 'c1' });
    socket.emit('call:declined', { callId: 'k1', userId: 'u3' });
    expect(engine.getState().notice).toBe('Chitra declined the call.');
  });
});

describe('errors from the server', () => {
  it.each([
    ['call-full', /full/],
    ['already-in-call', /already in a call/],
    ['no-such-call', /already ended/],
    ['not-a-member', /not part of/],
  ])('%s becomes a friendly message and returns to idle', async (code, text) => {
    const { socket, engine } = setup();
    await engine.start('c1', 'audio');
    socket.emit('call:error', { error: code });
    expect(engine.getState().phase).toBe('idle');
    expect(engine.getState().error).toMatch(text as RegExp);
  });

  it('an unknown code still gets a sensible message', async () => {
    const { socket, engine } = setup();
    await engine.start('c1', 'audio');
    socket.emit('call:error', { error: 'weird' });
    expect(engine.getState().error).toMatch(/could not be completed/);
  });

  it('explains device problems', () => {
    expect(mediaProblem({ name: 'NotAllowedError' }, true).text).toMatch(/Allow the microphone and camera/);
    expect(mediaProblem({ name: 'NotFoundError' }, true).noCamera).toBe(true);
    expect(mediaProblem({ name: 'NotReadableError' }, false).text).toMatch(/another app/);
  });
});

describe('React re-running its effect on the same engine (Strict Mode in development)', () => {
  it('still rings after destroy() followed by attach()', () => {
    const handlers = new Map<string, Set<(m: any) => void>>();
    const socket = {
      send: () => true,
      on(type: string, fn: (m: any) => void) { (handlers.get(type) ?? handlers.set(type, new Set()).get(type)!).add(fn); return () => { handlers.get(type)?.delete(fn); }; },
      onStatus: () => () => undefined,
    };
    const engine = new CallEngine({ socket, me: () => ({ id: 'u1', name: 'Asha' }), nameOf: () => 'Bala', getIceServers: async () => [] });
    const ring = () => handlers.get('call:incoming')?.forEach((h) => h({ type: 'call:incoming', callId: 'k1', conversationId: 'c1', mode: 'audio', from: { id: 'u2', name: 'Bala' } }));
    engine.destroy();
    ring();
    expect(engine.getState().phase).toBe('idle'); // detached: deaf on purpose
    engine.attach();
    engine.attach(); // a second attach must not double up
    expect(handlers.get('call:incoming')?.size).toBe(1);
    ring();
    expect(engine.getState()).toMatchObject({ phase: 'ringing-in', callId: 'k1' });
  });
});
