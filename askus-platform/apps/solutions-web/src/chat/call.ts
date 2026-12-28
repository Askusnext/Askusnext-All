import type { IceServer } from '../api/chat';
import type { ServerEvent } from './socket';

/**
 * Audio / video calls between browsers, peer to peer (WebRTC, full mesh: everyone sends to everyone, fine up to 6).
 * The server only introduces people and relays the hand-shake (see backend chat.calls.ts). The person who JOINS
 * is always the one who makes the offer to each person already in the call, so two people never offer at once.
 */
export type CallMode = 'audio' | 'video';
export type CallPhase = 'idle' | 'ringing-in' | 'calling' | 'in-call';

export interface Participant {
  userId: string;
  name: string;
  stream: MediaStream | null;
  audio: boolean;
  video: boolean;
  /** The picture is a shared screen, not a camera. */
  screen: boolean;
  link: 'connecting' | 'connected' | 'failed';
}

export interface CallState {
  phase: CallPhase;
  callId: string | null;
  conversationId: string | null;
  mode: CallMode;
  title: string | null;
  isGroup: boolean;
  /** Who is ringing us (phase 'ringing-in'). */
  from: { id: string; name: string } | null;
  participants: Participant[];
  localStream: MediaStream | null;
  micOn: boolean;
  cameraOn: boolean;
  /** Our screen is being shared, and the picture we send is the screen. */
  sharing: boolean;
  /** What we are sharing, for our own preview. */
  screenStream: MediaStream | null;
  /** When the call was answered (ms epoch); the screen shows the time since. */
  startedAt: number | null;
  /** A problem to show (denied microphone, call full...). Cleared by the next action. */
  error: string | null;
  /** A passing message ("Priya declined", "Camera not found, continuing with audio only"). */
  notice: string | null;
}

export interface CallSocket {
  send(msg: Record<string, unknown>): boolean;
  on(type: string, fn: (m: ServerEvent) => void): () => void;
  onStatus?(fn: (s: 'closed' | 'connecting' | 'ready') => void): () => void;
}

export interface CallDeps {
  socket: CallSocket;
  me: () => { id: string; name: string } | null;
  nameOf: (userId: string) => string;
  getIceServers: () => Promise<IceServer[]>;
  createPeer?: (config: RTCConfiguration) => RTCPeerConnection;
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  getDisplayMedia?: () => Promise<MediaStream>;
}

export const CALL_ERRORS: Record<string, string> = {
  'not-a-member': 'You are not part of this conversation.',
  'already-in-call': 'You are already in a call.',
  'no-such-call': 'That call has already ended.',
  'call-full': 'This call is full (up to 6 people can join).',
};

const INVITE_ERRORS: Record<string, (who: string) => string> = {
  offline: (who) => `${who} is offline.`,
  'already-in-call': (who) => `${who} is already in a call.`,
  'call-full': () => 'This call is full (up to 6 people can join).',
};

/** A readable reason for a getUserMedia failure. */
export function mediaProblem(e: unknown, wantsVideo: boolean): { text: string; noCamera: boolean } {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return { text: `Allow the microphone${wantsVideo ? ' and camera' : ''} in your browser to make calls.`, noCamera: false };
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { text: wantsVideo ? 'No camera or microphone was found.' : 'No microphone was found.', noCamera: true };
  if (name === 'NotReadableError') return { text: 'Your microphone or camera is being used by another app.', noCamera: false };
  return { text: 'Could not start your microphone or camera.', noCamera: false };
}

const idleState = (): CallState => ({
  phase: 'idle', callId: null, conversationId: null, mode: 'video', title: null, isGroup: false, from: null, participants: [],
  localStream: null, micOn: true, cameraOn: true, sharing: false, screenStream: null, startedAt: null, error: null, notice: null,
});

interface Peer { pc: RTCPeerConnection; pendingIce: RTCIceCandidateInit[]; remoteSet: boolean; remote: MediaStream | null }

export class CallEngine {
  private state: CallState = idleState();
  private readonly listeners = new Set<() => void>();
  private peers = new Map<string, Peer>();
  // One line of handshake messages per person, handled strictly in order of arrival.
  private signals = new Map<string, Promise<void>>();
  private readonly offs: (() => void)[] = [];
  private seq = 0; // bumped on every new call/cleanup so a late async step can tell it is stale

  private attached = false;

  constructor(private readonly d: CallDeps) {
    this.attach();
  }

  /** Listens to the socket. Safe to call again after `destroy()`: React may re-run an effect on the same engine. */
  attach() {
    if (this.attached) return;
    this.attached = true;
    const s = this.d.socket;
    this.offs.push(
      s.on('call:started', (m) => this.onStarted(m)),
      s.on('call:incoming', (m) => this.onIncoming(m)),
      s.on('call:joined', (m) => this.onJoined(m)),
      s.on('call:peer-joined', (m) => this.onPeerJoined(m)),
      s.on('call:peer-left', (m) => this.onPeerLeft(m)),
      s.on('call:signal', (m) => this.queueSignal(m)),
      s.on('call:declined', (m) => this.onDeclined(m)),
      s.on('call:handled', (m) => this.onHandled(m)),
      s.on('call:ended', (m) => this.onEnded(m)),
      s.on('call:media', (m) => this.onMedia(m)),
      s.on('call:invited', (m) => this.onInviteNews(m, (who) => `Calling ${who}…`)),
      s.on('call:no-answer', (m) => this.onInviteNews(m, (who) => `${who} did not answer.`)),
      s.on('call:invite-failed', (m) => this.onInviteNews(m, (who) => INVITE_ERRORS[m.reason]?.(who) ?? `${who} could not be added.`)),
      s.on('call:error', (m) => this.onError(m)),
    );
    if (s.onStatus) this.offs.push(s.onStatus((st) => { if (st === 'closed' && this.state.phase !== 'idle') this.finish('The connection was lost, so the call ended.'); }));
  }

  // ── observable state ──

  getState = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private set(patch: Partial<CallState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  private setParticipant(userId: string, patch: Partial<Participant>) {
    const has = this.state.participants.some((p) => p.userId === userId);
    this.set({
      participants: has
        ? this.state.participants.map((p) => (p.userId === userId ? { ...p, ...patch } : p))
        : [...this.state.participants, { userId, name: this.d.nameOf(userId), stream: null, audio: true, video: this.state.mode === 'video', screen: false, link: 'connecting', ...patch }],
    });
  }

  destroy() {
    this.offs.forEach((o) => o());
    this.offs.length = 0;
    this.attached = false;
    this.cleanup();
  }

  // ── actions ──

  /** Start (or join, if one is already running) a call in a conversation. */
  async start(conversationId: string, mode: CallMode, meta: { title?: string | null; isGroup?: boolean } = {}) {
    if (this.state.phase !== 'idle') return;
    const seq = ++this.seq;
    this.set({ ...idleState(), phase: 'calling', conversationId, mode, title: meta.title ?? null, isGroup: Boolean(meta.isGroup) });
    const media = await this.acquire(mode);
    if (seq !== this.seq) { media?.getTracks().forEach((t) => t.stop()); return; }
    if (!media) return this.finish(null);
    this.attachLocal(media);
    if (!this.d.socket.send({ type: 'call:start', conversationId, mode: this.state.mode })) this.finish('You are offline. Reconnecting, try again in a moment.');
  }

  /** Pick up a ringing call. `mode` can be 'audio' to join a video call without the camera. */
  async accept(mode?: CallMode) {
    const s = this.state;
    if (s.phase !== 'ringing-in' || !s.callId) return;
    const seq = ++this.seq;
    const want = mode ?? s.mode;
    this.set({ mode: want, error: null, notice: null });
    const media = await this.acquire(want);
    if (seq !== this.seq) { media?.getTracks().forEach((t) => t.stop()); return; }
    if (!media) { this.d.socket.send({ type: 'call:decline', callId: s.callId }); return this.finish(null); }
    this.attachLocal(media);
    if (!this.d.socket.send({ type: 'call:join', callId: s.callId })) this.finish('You are offline. Reconnecting, try again in a moment.');
  }

  decline() {
    const s = this.state;
    if (s.phase !== 'ringing-in') return;
    if (s.callId) this.d.socket.send({ type: 'call:decline', callId: s.callId });
    this.cleanup();
  }

  hangup() {
    if (this.state.phase === 'idle') return;
    this.d.socket.send({ type: 'call:leave', callId: this.state.callId });
    this.cleanup();
  }

  /** Ring one more person into the current call. */
  invite(userId: string) {
    const s = this.state;
    if (!s.callId || (s.phase !== 'calling' && s.phase !== 'in-call')) return;
    this.d.socket.send({ type: 'call:invite', callId: s.callId, userId });
  }

  toggleMic() { this.toggle('audio'); }
  toggleCamera() { this.toggle('video'); }
  private toggle(kind: 'audio' | 'video') {
    const tracks = this.state.localStream?.getTracks().filter((t) => t.kind === kind) ?? [];
    if (!tracks.length) return;
    const on = !tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = on; });
    this.set(kind === 'audio' ? { micOn: on } : { cameraOn: on });
    this.sendMedia();
  }
  private hasVideo() { return (this.state.localStream?.getVideoTracks().length ?? 0) > 0; }
  private sendMedia() {
    const s = this.state;
    this.d.socket.send({ type: 'call:media', callId: s.callId, audio: s.micOn, video: s.sharing || (s.cameraOn && this.hasVideo()), ...(s.sharing ? { screen: true } : {}) });
  }

  /** The sender that carries our picture (camera or screen) to one person. */
  private videoSender(pc: RTCPeerConnection): RTCRtpSender | undefined {
    return pc.getTransceivers?.().find((t) => t.receiver.track?.kind === 'video')?.sender;
  }

  /** Start or stop sharing the screen. Swaps the picture we already send, so nobody has to reconnect. */
  async toggleScreen() {
    const s = this.state;
    if (s.phase !== 'in-call' && s.phase !== 'calling') return;
    if (s.sharing) { await this.stopScreen(); return; }
    const gdm = this.d.getDisplayMedia ?? (() => navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }));
    const seq = this.seq;
    let stream: MediaStream;
    try { stream = await gdm(); } catch (e) {
      const name = (e as { name?: string })?.name;
      // Closing the picker is not an error.
      if (name !== 'NotAllowedError' && name !== 'AbortError') this.set({ notice: 'Screen sharing is not available in this browser.' });
      return;
    }
    if (seq !== this.seq) { stream.getTracks().forEach((t) => t.stop()); return; }
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    track.onended = () => { void this.stopScreen(); }; // the browser's own "Stop sharing" button
    this.set({ sharing: true, screenStream: stream });
    await this.sendPicture(track);
    this.sendMedia();
  }

  private async stopScreen() {
    const s = this.state;
    if (!s.sharing) return;
    s.screenStream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.set({ sharing: false, screenStream: null });
    await this.sendPicture(this.state.localStream?.getVideoTracks()[0] ?? null);
    this.sendMedia();
  }

  /** Someone joining while we share our screen gets it too. */
  private sendScreenTo(pc: RTCPeerConnection) {
    const sharing = this.state.screenStream?.getVideoTracks()[0];
    if (sharing) void this.videoSender(pc)?.replaceTrack(sharing).catch(() => undefined);
  }

  /** Answering without a camera: the offer's picture line is only for receiving until we say we may send on it as well. */
  private openPicture(pc: RTCPeerConnection) {
    const line = pc.getTransceivers?.().find((t) => t.receiver.track?.kind === 'video');
    if (line?.direction === 'recvonly') line.direction = 'sendrecv';
    this.sendScreenTo(pc);
  }

  private async sendPicture(track: MediaStreamTrack | null) {
    await Promise.all([...this.peers.values()].map((p) => this.videoSender(p.pc)?.replaceTrack(track).catch(() => undefined)));
  }

  clearMessages() { if (this.state.error || this.state.notice) this.set({ error: null, notice: null }); }

  // ── media ──

  private async acquire(mode: CallMode): Promise<MediaStream | null> {
    const gum = this.d.getUserMedia ?? ((c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c));
    try {
      return await gum({ audio: true, video: mode === 'video' });
    } catch (e) {
      const p = mediaProblem(e, mode === 'video');
      // No camera: carry on with the microphone only, and say so.
      if (mode === 'video' && p.noCamera) {
        try {
          const audio = await gum({ audio: true, video: false });
          this.set({ mode: 'audio', notice: 'No camera was found, so you are joining with audio only.' });
          return audio;
        } catch (e2) { this.set({ error: mediaProblem(e2, false).text }); return null; }
      }
      this.set({ error: p.text });
      return null;
    }
  }

  private attachLocal(stream: MediaStream) {
    this.set({ localStream: stream, micOn: true, cameraOn: stream.getVideoTracks().length > 0 });
  }

  // ── server events ──

  private onStarted(m: ServerEvent) {
    if (this.state.phase !== 'calling' || this.state.callId) return;
    this.set({ callId: m.callId, conversationId: m.conversationId ?? this.state.conversationId });
  }

  private onIncoming(m: ServerEvent) {
    // Already busy: ignore (the caller keeps ringing until someone else answers or it times out).
    if (this.state.phase !== 'idle') return;
    this.set({
      ...idleState(), phase: 'ringing-in', callId: m.callId, conversationId: m.conversationId, mode: m.mode === 'audio' ? 'audio' : 'video',
      title: m.title ?? null, isGroup: Boolean(m.isGroup), from: m.from ?? null,
    });
  }

  private async onJoined(m: ServerEvent) {
    const s = this.state;
    // Either we answered a ring, or we started a call in a conversation where one was already running.
    if (!(s.phase === 'ringing-in' || s.phase === 'calling') || !this.state.localStream) return;
    const peers: string[] = Array.isArray(m.peers) ? m.peers : [];
    this.set({ phase: 'in-call', callId: m.callId, conversationId: m.conversationId ?? s.conversationId, startedAt: Date.now(), from: null });
    this.sendMedia();
    const seq = this.seq;
    // We joined, so we make the offer to everybody already here.
    for (const userId of peers) {
      this.setParticipant(userId, m.names?.[userId] ? { name: m.names[userId] } : {});
      await this.connectTo(userId, true, seq);
    }
  }

  private onPeerJoined(m: ServerEvent) {
    const s = this.state;
    if (s.callId !== m.callId || (s.phase !== 'calling' && s.phase !== 'in-call')) return;
    // Waits for that person's offer. The first one to arrive makes this an answered call.
    this.set({ phase: 'in-call', startedAt: s.startedAt ?? Date.now() });
    this.setParticipant(m.userId, m.name ? { name: m.name } : {});
    // They only hear of changes from now on, so tell them how things stand: muted, no camera, sharing a screen.
    this.sendMedia();
  }

  private onPeerLeft(m: ServerEvent) {
    if (this.state.callId !== m.callId) return;
    this.closePeer(m.userId);
    this.set({ participants: this.state.participants.filter((p) => p.userId !== m.userId) });
  }

  /**
   * Candidates follow an offer immediately, but building the connection for that offer takes a moment (it fetches the
   * ICE servers). Handled side by side they found no connection yet and were lost, so the call never connected.
   */
  private queueSignal(m: ServerEvent) {
    const from: string = m.from;
    const next = (this.signals.get(from) ?? Promise.resolve()).then(() => this.onSignal(m)).catch(() => undefined);
    this.signals.set(from, next);
  }

  private async onSignal(m: ServerEvent) {
    if (this.state.callId !== m.callId || (this.state.phase !== 'in-call' && this.state.phase !== 'calling')) return;
    const from: string = m.from;
    const data = (m.data ?? {}) as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
    let peer = this.peers.get(from);
    if (!peer) {
      if (!data.sdp) return;
      this.setParticipant(from, {});
      peer = (await this.connectTo(from, false, this.seq)) ?? undefined;
      if (!peer) return;
    }
    try {
      if (data.sdp) {
        await peer.pc.setRemoteDescription(data.sdp);
        peer.remoteSet = true;
        for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => undefined);
        if (data.sdp.type === 'offer') {
          this.openPicture(peer.pc);
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          this.d.socket.send({ type: 'call:signal', callId: this.state.callId, to: from, data: { sdp: peer.pc.localDescription ?? answer } });
        }
      } else if (data.candidate) {
        if (peer.remoteSet) await peer.pc.addIceCandidate(data.candidate).catch(() => undefined);
        else peer.pendingIce.push(data.candidate);
      }
    } catch {
      this.setParticipant(from, { link: 'failed' });
    }
  }

  private onDeclined(m: ServerEvent) {
    if (this.state.callId !== m.callId) return;
    this.set({ notice: `${this.d.nameOf(m.userId)} declined the call.` });
  }

  private onInviteNews(m: ServerEvent, text: (who: string) => string) {
    if (this.state.callId !== m.callId) return;
    this.set({ notice: text(this.d.nameOf(m.userId)) });
  }

  private onHandled(m: ServerEvent) {
    // Answered or declined on another of my browsers: stop ringing here.
    if (this.state.phase === 'ringing-in' && this.state.callId === m.callId) this.cleanup();
  }

  private onEnded(m: ServerEvent) {
    if (this.state.callId !== m.callId) return;
    const text = this.state.phase === 'ringing-in' ? null
      : m.status === 'missed' ? 'Nobody answered.'
      : m.status === 'declined' ? 'The call was declined.'
      : null;
    this.finish(text);
  }

  private onMedia(m: ServerEvent) {
    if (this.state.callId !== m.callId) return;
    this.setParticipant(m.userId, { audio: m.audio !== false, video: m.video === true, screen: m.screen === true });
  }

  private onError(m: ServerEvent) {
    if (this.state.phase === 'idle') return;
    this.finish(CALL_ERRORS[m.error] ?? 'The call could not be completed.', true);
  }

  // ── peers ──

  private async connectTo(userId: string, initiator: boolean, seq: number): Promise<Peer | null> {
    let servers: IceServer[] = [];
    try { servers = await this.d.getIceServers(); } catch { servers = [{ urls: 'stun:stun.l.google.com:19302' }]; }
    if (seq !== this.seq) return null;
    const make = this.d.createPeer ?? ((c: RTCConfiguration) => new RTCPeerConnection(c));
    const pc = make({ iceServers: servers as RTCIceServer[] });
    const peer: Peer = { pc, pendingIce: [], remoteSet: false, remote: null };
    this.peers.set(userId, peer);
    const local = this.state.localStream;
    local?.getTracks().forEach((t) => pc.addTrack(t, local));
    // A call without a camera still gets a (silent) picture line, so a screen can be shared later without reconnecting.
    // Only the offer adds it: the one who answers takes the offer's line (see openPicture).
    if (initiator) {
      if (!local || local.getVideoTracks().length === 0) pc.addTransceiver?.('video', { direction: 'sendrecv' });
      this.sendScreenTo(pc);
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.d.socket.send({ type: 'call:signal', callId: this.state.callId, to: userId, data: { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate } });
    };
    pc.ontrack = (e) => {
      // One stream per person holds their sound and picture, however the tracks arrived.
      if (!peer.remote) peer.remote = e.streams?.[0] ?? (typeof MediaStream !== 'undefined' ? new MediaStream() : null);
      if (peer.remote && !peer.remote.getTracks().includes(e.track)) peer.remote.addTrack(e.track);
      this.setParticipant(userId, { stream: peer.remote });
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') this.setParticipant(userId, { link: 'connected' });
      else if (st === 'failed') this.setParticipant(userId, { link: 'failed' });
    };
    if (initiator) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.d.socket.send({ type: 'call:signal', callId: this.state.callId, to: userId, data: { sdp: pc.localDescription ?? offer } });
      } catch {
        this.setParticipant(userId, { link: 'failed' });
      }
    }
    return peer;
  }

  private closePeer(userId: string) {
    const p = this.peers.get(userId);
    this.peers.delete(userId);
    if (!p) return;
    p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null;
    try { p.pc.close(); } catch { /* already closed */ }
  }

  // ── finishing ──

  /** Stops everything and goes back to idle; `text` is shown to the person afterwards. */
  private finish(text: string | null, asError = false) {
    const keepError = this.state.error;
    this.cleanup();
    if (text) this.set(asError ? { error: text } : { notice: text });
    else if (keepError) this.set({ error: keepError });
  }

  private cleanup() {
    this.seq++;
    this.signals.clear();
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.state.localStream?.getTracks().forEach((t) => t.stop());
    this.state.screenStream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.set(idleState());
  }
}
