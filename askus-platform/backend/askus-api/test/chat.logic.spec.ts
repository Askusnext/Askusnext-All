/** Team chat rules that need no database: who may chat, which files may be shared, and how live calls behave. */
import { Role } from '../src/common/roles';
import { ATTACHMENT_TYPES, attachmentRule, canUseChat, cfCacheReset, chatKeyPattern, directKeyOf, iceServers, MAX_CALL_PARTICIPANTS, MB } from '../src/chat/chat.access';
import { CallRegistry, type CallResult, type Effect } from '../src/chat/chat.calls';

describe('who may use team chat', () => {
  it('lets Super Admin, Admin and Employee in', () => {
    for (const r of [Role.SuperAdmin, Role.Admin, Role.Employee]) expect(canUseChat({ roles: [r] })).toBe(true);
  });
  it('keeps business partners (Agents), customers and product admins out', () => {
    for (const r of [Role.Agent, Role.Customer, Role.TaxiAdmin, Role.LoansAdmin]) expect(canUseChat({ roles: [r] })).toBe(false);
    expect(canUseChat({ roles: [] })).toBe(false);
    expect(canUseChat(null)).toBe(false);
  });
  it('an Employee who is also an Agent is still staff', () => {
    expect(canUseChat({ roles: [Role.Agent, Role.Employee] })).toBe(true);
  });
});

describe('files shared in a chat', () => {
  it('accepts pictures, videos, PDF and Word files', () => {
    for (const t of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) {
      expect(attachmentRule(t, 1000)).toHaveProperty('rule');
    }
  });
  it('refuses everything else', () => {
    for (const t of ['application/zip', 'application/x-msdownload', 'text/html', 'image/svg+xml', 'application/octet-stream']) {
      expect(attachmentRule(t, 1000)).toHaveProperty('error');
    }
  });
  it('applies a size limit per kind', () => {
    expect(attachmentRule('image/png', 15 * MB)).toHaveProperty('rule');
    expect(attachmentRule('image/png', 15 * MB + 1)).toHaveProperty('error');
    expect(attachmentRule('video/mp4', 100 * MB)).toHaveProperty('rule');
    expect(attachmentRule('video/mp4', 100 * MB + 1)).toHaveProperty('error');
    expect(attachmentRule('application/pdf', 25 * MB + 1)).toHaveProperty('error');
    expect(attachmentRule('application/pdf', 0)).toHaveProperty('error');
    expect(attachmentRule('application/pdf', 1.5)).toHaveProperty('error');
    expect(ATTACHMENT_TYPES['video/mp4'].kind).toBe('video');
  });
  it('only accepts a storage key inside the same conversation', () => {
    const conv = '11111111-1111-4111-8111-111111111111';
    const other = '22222222-2222-4222-8222-222222222222';
    const file = '33333333-3333-4333-8333-333333333333';
    expect(chatKeyPattern(conv).test(`chat/${conv}/${file}.pdf`)).toBe(true);
    expect(chatKeyPattern(conv).test(`chat/${other}/${file}.pdf`)).toBe(false);
    expect(chatKeyPattern(conv).test(`ticket-docs/${conv}/${file}.pdf`)).toBe(false);
    expect(chatKeyPattern(conv).test(`chat/${conv}/${file}.exe`)).toBe(false);
    expect(chatKeyPattern(conv).test(`chat/${conv}/../${file}.pdf`)).toBe(false);
  });
});

describe('one-to-one chats', () => {
  it('give the same key whichever person opens it', () => {
    expect(directKeyOf('b', 'a')).toBe(directKeyOf('a', 'b'));
  });
});

describe('call servers', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });
  it('always offers STUN and adds TURN only when it is configured', async () => {
    delete process.env.CHAT_TURN_URLS;
    delete process.env.CHAT_CF_TURN_ID;
    expect(await iceServers('u1')).toHaveLength(1);
    process.env.CHAT_TURN_URLS = 'turn:t.example.com:3478';
    process.env.CHAT_TURN_SECRET = 'shh';
    const [, turn] = await iceServers('u1', 1_000_000);
    expect(turn.username).toBe(`${1000 + 6 * 3600}:u1`);
    expect(turn.credential).toBeTruthy();
  });

  it('uses Cloudflare Calls when it is configured, asking only once within a day', async () => {
    delete process.env.CHAT_TURN_URLS;
    process.env.CHAT_CF_TURN_ID = 'app1';
    process.env.CHAT_CF_TURN_TOKEN = 'secret-token';
    const body = { iceServers: { urls: ['stun:turn.cloudflare.com:3478', 'turn:turn.cloudflare.com:3478?transport=udp'], username: 'cf-user', credential: 'cf-pass' } };
    const fetchFn = jest.fn().mockResolvedValue({ ok: true, json: async () => body });
    const servers = await iceServers('u1', Date.now(), fetchFn as unknown as typeof fetch);
    expect(servers).toEqual([{ urls: body.iceServers.urls, username: 'cf-user', credential: 'cf-pass' }]);
    expect(fetchFn).toHaveBeenCalledWith('https://rtc.live.cloudflare.com/v1/turn/keys/app1/credentials/generate', expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer secret-token', 'Content-Type': 'application/json' } }));

    // A second call soon after reuses the credential instead of asking Cloudflare again.
    await iceServers('u2', Date.now(), fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('falls back to our own STUN/TURN when Cloudflare refuses or cannot be reached', async () => {
    process.env.CHAT_CF_TURN_ID = 'app1';
    process.env.CHAT_CF_TURN_TOKEN = 'wrong-token';
    process.env.CHAT_TURN_URLS = 'turn:t.example.com:3478';
    process.env.CHAT_TURN_USERNAME = 'u';
    process.env.CHAT_TURN_CREDENTIAL = 'p';
    for (const fetchFn of [jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) }), jest.fn().mockRejectedValue(new Error('network down'))]) {
      cfCacheReset();
      const servers = await iceServers('u1', Date.now(), fetchFn as unknown as typeof fetch);
      expect(servers).toEqual([{ urls: ['stun:stun.l.google.com:19302'] }, { urls: ['turn:t.example.com:3478'], username: 'u', credential: 'p' }]);
    }
    delete process.env.CHAT_CF_TURN_ID;
    delete process.env.CHAT_CF_TURN_TOKEN;
    delete process.env.CHAT_TURN_URLS;
    delete process.env.CHAT_TURN_USERNAME;
    delete process.env.CHAT_TURN_CREDENTIAL;
  });
});

// ─────────────────────────── calls ───────────────────────────

const msgs = (r: CallResult) => (r.ok ? r.effects : []) as Effect[];
const types = (r: CallResult) => msgs(r).map((e) => e.msg.type);
const reg = () => { let n = 0; let t = 1_000_000; const r = new CallRegistry(() => t, () => `call${++n}`); return { r, tick: (ms: number) => { t += ms; } }; };
const START = { userName: 'Asha', title: null, isGroup: false } as const;

describe('a one-to-one call', () => {
  it('rings the other person, and answering connects them', () => {
    const { r } = reg();
    const s = r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'video' });
    expect(types(s)).toEqual(['call:started', 'call:incoming']);
    expect((msgs(s)[1].to as { users: string[] }).users).toEqual(['b']);
    const j = r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: ['a', 'b'] });
    expect(types(j)).toEqual(['call:joined', 'call:peer-joined', 'call:handled']);
    expect(msgs(j)[0].msg.peers).toEqual(['a']);
    expect(r.activeFor('c1')?.participantIds.sort()).toEqual(['a', 'b']);
  });

  it('relays handshake messages only between people in the call', () => {
    const { r } = reg();
    r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b', 'x'], mode: 'audio' });
    r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: ['a', 'b', 'x'] });
    const ok = r.signal({ connId: 'cb', callId: 'call1', to: 'a', data: { sdp: 'offer' } });
    expect(msgs(ok)).toEqual([{ to: { conn: 'ca' }, msg: { type: 'call:signal', callId: 'call1', from: 'b', data: { sdp: 'offer' } } }]);
    expect(r.signal({ connId: 'cx', callId: 'call1', to: 'a', data: {} }).ok).toBe(false); // x never joined
    expect(r.signal({ connId: 'cb', callId: 'call1', to: 'x', data: {} }).ok).toBe(false); // x is not in the call
    expect(r.signal({ connId: 'cb', callId: 'call1', to: 'b', data: {} }).ok).toBe(false); // not to yourself
  });

  it('declining ends it, logged as declined with no duration', () => {
    const { r } = reg();
    r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio' });
    const d = r.decline({ userId: 'b', connId: 'cb', callId: 'call1' });
    expect(d.ok && d.ended).toMatchObject({ status: 'declined', durationSec: 0, startedById: 'a', conversationId: 'c1' });
    expect(r.activeFor('c1')).toBeNull();
  });

  it('hanging up before it is answered is a cancelled call; ringing out is a missed one', () => {
    const a = reg();
    a.r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio' });
    const l = a.r.leave('ca');
    expect(l.ok && l.ended?.status).toBe('cancelled');

    const b = reg();
    b.r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio' });
    const m = b.r.expireUnanswered('call1');
    expect(m.ok && m.ended?.status).toBe('missed');
    expect(b.r.activeFor('c1')).toBeNull();
  });

  it('once answered, either person hanging up ends it and the time is counted', () => {
    const { r, tick } = reg();
    r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'video' });
    r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: ['a', 'b'] });
    tick(125_000);
    const e = r.leave('cb');
    expect(e.ok && e.ended).toMatchObject({ status: 'ended', durationSec: 125 });
    expect(types(e)).toContain('call:ended');
    expect(r.size).toBe(0);
    expect(r.callOfConn('ca')).toBeNull();
  });

  it('a person can only be in one call, and only members may start or join', () => {
    const { r } = reg();
    r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio' });
    const second = r.start({ ...START, userId: 'a', connId: 'ca2', conversationId: 'c2', memberIds: ['a', 'z'], mode: 'audio' });
    expect(second).toEqual({ ok: false, error: 'already-in-call' });
    expect(r.start({ ...START, userId: 'out', connId: 'co', conversationId: 'c9', memberIds: ['a', 'b'], mode: 'audio' })).toEqual({ ok: false, error: 'not-a-member' });
    expect(r.join({ userId: 'out', connId: 'co', callId: 'call1', memberIds: ['a', 'b'] })).toEqual({ ok: false, error: 'not-a-member' });
    expect(r.join({ userId: 'b', connId: 'cb', callId: 'nope', memberIds: ['a', 'b'] })).toEqual({ ok: false, error: 'no-such-call' });
  });

  it('calling again while the conversation is already on a call joins that call', () => {
    const { r } = reg();
    r.start({ ...START, userId: 'a', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio' });
    const again = r.start({ ...START, userId: 'b', connId: 'cb', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio' });
    expect(types(again)).toContain('call:joined');
    expect(r.size).toBe(1);
  });
});

describe('a group call', () => {
  const members = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const group = () => {
    const x = reg();
    x.r.start({ ...START, isGroup: true, title: 'Team', userId: 'a', connId: 'ca', conversationId: 'g1', memberIds: members, mode: 'video' });
    return x;
  };

  it('rings everyone else, who can join one by one while others stay', () => {
    const { r } = group();
    r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: members });
    const c = r.join({ userId: 'c', connId: 'cc', callId: 'call1', memberIds: members });
    expect(msgs(c)[0].msg.peers).toEqual(['a', 'b']);
    const peerJoined = msgs(c).filter((e) => e.msg.type === 'call:peer-joined').map((e) => (e.to as { conn: string }).conn).sort();
    expect(peerJoined).toEqual(['ca', 'cb']);
    // one leaving does not end it while two remain
    const l = r.leave('cb');
    expect(l.ok && l.ended).toBeFalsy();
    expect(r.activeFor('g1')?.participantIds.sort()).toEqual(['a', 'c']);
  });

  it(`holds at most ${MAX_CALL_PARTICIPANTS} people`, () => {
    const { r } = group();
    for (const u of members.slice(1, MAX_CALL_PARTICIPANTS)) expect(r.join({ userId: u, connId: `c${u}`, callId: 'call1', memberIds: members }).ok).toBe(true);
    expect(r.join({ userId: 'g', connId: 'cg', callId: 'call1', memberIds: members })).toEqual({ ok: false, error: 'call-full' });
  });

  it('one person declining does not end it; everyone declining does', () => {
    const { r } = group();
    expect(r.decline({ userId: 'b', connId: 'cb', callId: 'call1' }).ok).toBe(true);
    expect(r.activeFor('g1')).not.toBeNull();
    let last: CallResult = { ok: true, effects: [] };
    for (const u of ['c', 'd', 'e', 'f', 'g']) last = r.decline({ userId: u, connId: `c${u}`, callId: 'call1' });
    expect(last.ok && last.ended?.status).toBe('declined');
  });

  it('the person who answers on one device stops the ringing on their other devices', () => {
    const { r } = group();
    const j = r.join({ userId: 'b', connId: 'cb1', callId: 'call1', memberIds: members });
    expect(msgs(j).find((e) => e.msg.type === 'call:handled')?.to).toEqual({ users: ['b'], exceptConn: 'cb1' });
  });

  it('dropping a connection is hanging up, and the last two people leaving ends the call', () => {
    const { r } = group();
    r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: members });
    const first = r.leave('ca'); // starter's tab closes
    expect(first.ok && first.ended).toMatchObject({ status: 'ended' }); // only b would remain after an answered call
  });

  it('relays mute and camera state to the others', () => {
    const { r } = group();
    r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: members });
    const m = r.media({ connId: 'cb', callId: 'call1', audio: false, video: true });
    expect(msgs(m)).toEqual([{ to: { conn: 'ca' }, msg: { type: 'call:media', callId: 'call1', userId: 'b', audio: false, video: true } }]);
  });
});

describe('adding someone to a running call', () => {
  const answered = () => {
    const x = reg();
    x.r.start({ userId: 'a', userName: 'Asha', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio', title: null, isGroup: false });
    x.r.join({ userId: 'b', userName: 'Bala', connId: 'cb', callId: 'call1', memberIds: ['a', 'b'] });
    return x;
  };

  it('rings them, lets them join and connects them to everyone', () => {
    const { r } = answered();
    const ring = r.invite({ connId: 'ca', callId: 'call1', userId: 'x' });
    expect(ring.ok && ring.effects[0]).toMatchObject({ to: { users: ['x'] }, msg: { type: 'call:incoming', from: { id: 'a', name: 'Asha' } } });
    expect(r.isInvited('call1', 'x')).toBe(true);
    const joined = r.join({ userId: 'x', userName: 'Xavier', connId: 'cx', callId: 'call1', memberIds: ['x'] });
    expect(joined.ok && joined.effects[0].msg).toMatchObject({ type: 'call:joined', peers: ['a', 'b'], names: { a: 'Asha', b: 'Bala' } });
    expect(r.isInvited('call1', 'x')).toBe(false);
  });

  it('only someone in the call can add, and not a person already there', () => {
    const { r } = answered();
    expect(r.invite({ connId: 'stranger', callId: 'call1', userId: 'x' })).toEqual({ ok: false, error: 'not-in-call' });
    expect(r.invite({ connId: 'ca', callId: 'call1', userId: 'b' })).toEqual({ ok: false, error: 'already-in-call' });
  });

  it('rings again for a browser that connects while the call is still ringing', () => {
    const { r } = reg();
    r.start({ userId: 'a', userName: 'Asha', connId: 'ca', conversationId: 'c1', memberIds: ['a', 'b'], mode: 'audio', title: null, isGroup: false });
    expect(r.ringingFor('b')).toMatchObject([{ type: 'call:incoming', callId: 'call1', from: { name: 'Asha' } }]);
    expect(r.ringingFor('a')).toEqual([]);
    expect(r.ringingFor('stranger')).toEqual([]);
    r.join({ userId: 'b', connId: 'cb', callId: 'call1', memberIds: ['a', 'b'] });
    expect(r.ringingFor('b')).toEqual([]);
  });

  it('stops ringing them if they do not answer, and the call carries on', () => {
    const { r } = answered();
    r.invite({ connId: 'ca', callId: 'call1', userId: 'x' });
    const gone = r.expireInvite('call1', 'x');
    expect(gone.ok && gone.effects.map((e) => e.msg.type)).toEqual(['call:handled', 'call:no-answer', 'call:no-answer']);
    expect(r.size).toBe(1);
    expect(r.isInvited('call1', 'x')).toBe(false);
  });
});
