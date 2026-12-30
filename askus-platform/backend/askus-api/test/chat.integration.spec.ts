/**
 * Team chat, file sharing and calls, end to end against a real Postgres (database `askus_chat_test`, dropped and
 * recreated on every run), the real Nest app and real WebSocket connections.
 */
import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import WebSocket from 'ws';
import { Role } from '../src/common/roles';
import { User } from '../src/identity/identity.entities';
import { ChatMessage } from '../src/chat/chat.entities';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_chat_test';
const ORIGIN = 'http://localhost:3005';
const baseUrl = new URL(process.env.DATABASE_URL!);
const testUrl = (() => {
  const u = new URL(baseUrl.toString());
  u.pathname = `/${TEST_DB}`;
  return u.toString();
})();

let app: INestApplication;
let base: string;
let wsBase: string;
let db: DataSource;
let jwt: JwtService;
const people: Record<string, { id: string; token: string; name: string }> = {};

async function call(who: string, method: string, path: string, body?: unknown, token = people[who]?.token) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined } as { status: number; body: any };
}
const id = (who: string) => people[who].id;

// A real chat socket with everything it received kept in order.
class Live {
  events: any[] = [];
  closed: number | null = null;
  ws: WebSocket;
  constructor(who: string, token = people[who]?.token, origin = ORIGIN) {
    this.ws = new WebSocket(`${wsBase}/ws/chat`, { headers: { Origin: origin } });
    this.ws.on('open', () => this.ws.send(JSON.stringify({ type: 'auth', token })));
    this.ws.on('message', (d) => this.events.push(JSON.parse(d.toString())));
    this.ws.on('close', (code) => { this.closed = code; });
    this.ws.on('error', () => { this.closed ??= -1; });
  }
  send(msg: unknown) { this.ws.send(JSON.stringify(msg)); }
  async until<T = any>(pred: (e: any) => boolean, ms = 4000): Promise<T> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = this.events.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 15));
    }
    throw new Error(`timed out waiting; saw ${JSON.stringify(this.events.map((e) => e.type))}`);
  }
  async closedWith(ms = 4000) {
    const end = Date.now() + ms;
    while (this.closed === null && Date.now() < end) await new Promise((r) => setTimeout(r, 15));
    return this.closed;
  }
  close() { try { this.ws.close(); } catch { /* done */ } }
}
const opened: Live[] = [];
const live = async (who: string) => { const l = new Live(who); opened.push(l); await l.until((e) => e.type === 'ready'); return l; };

beforeAll(async () => {
  const admin = new Client({ connectionString: new URL('/postgres', baseUrl).toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  for (const k of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'PUBLIC_API_URL']) delete process.env[k];
  Object.assign(process.env, {
    DATABASE_URL: testUrl, NODE_ENV: 'test', PRESENCE_DISABLE_EXPIRY: 'true', PRESENCE_SINGLE_INSTANCE_GUARD: 'false', DISABLE_RATE_LIMIT: 'true',
    DUMMY_OTP_CODE: '', SUPER_ADMIN_IDENTIFIER: '', ADMIN_IDENTIFIER: '', CORS_ORIGINS: ORIGIN,
  });
  const { ensureSchemas } = await import('../src/common/ensure-schemas');
  await ensureSchemas(testUrl, false);
  const { Test } = await import('@nestjs/testing');
  const { AppModule } = await import('../src/app.module');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  await app.listen(0);
  const root = `${await app.getUrl()}`.replace('[::1]', '127.0.0.1').replace('//[::]', '//127.0.0.1');
  base = `${root}/api`;
  wsBase = root.replace('http', 'ws');
  db = app.get(DataSource);
  jwt = app.get(JwtService);
  const users = app.get(getRepositoryToken(User));
  for (const [key, name, role] of [
    ['sa', 'Sam Super', Role.SuperAdmin], ['admin', 'Alice Admin', Role.Admin], ['emp1', 'Eve Employee', Role.Employee], ['emp2', 'Eli Employee', Role.Employee],
    ['agent', 'Ann Agent', Role.Agent], ['cust', 'Cy Customer', Role.Customer], ['off', 'Olu Disabled', Role.Employee],
  ] as const) {
    const row = await users.save(users.create({ fullName: name, email: `${key}@test.local`, roles: [role], permissions: [], isActive: key !== 'off', approvalStatus: 'APPROVED' }));
    people[key] = { id: row.id, name, token: jwt.sign({ sub: row.id, roles: [role], permissions: [], name }) };
  }
}, 900_000);

afterAll(async () => {
  opened.forEach((l) => l.close());
  await app?.close();
});

describe('who can use team chat', () => {
  it('Agents (business partners) and customers are refused everywhere', async () => {
    for (const who of ['agent', 'cust']) {
      expect((await call(who, 'GET', '/chat/conversations')).status).toBe(403);
      expect((await call(who, 'GET', '/chat/people')).status).toBe(403);
      expect((await call(who, 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp1') })).status).toBe(403);
    }
  });

  it('an Agent whose token claims to be an Admin is still refused, because roles are read from the database', async () => {
    const forged = jwt.sign({ sub: id('agent'), roles: [Role.Admin], permissions: [], name: 'Ann Agent' });
    expect((await call('agent', 'GET', '/chat/conversations', undefined, forged)).status).toBe(403);
  });

  it('a disabled staff member is refused', async () => {
    expect((await call('off', 'GET', '/chat/conversations')).status).toBe(403);
  });

  it('staff see only staff in the people list', async () => {
    const r = await call('emp1', 'GET', '/chat/people');
    expect(r.status).toBe(200);
    const names = r.body.map((p: any) => p.name).sort();
    expect(names).toEqual(['Alice Admin', 'Eli Employee', 'Sam Super']);
    expect((await call('emp1', 'GET', '/chat/people?q=eli')).body.map((p: any) => p.name)).toEqual(['Eli Employee']);
  });
});

describe('conversations', () => {
  it('the same two people always share one conversation', async () => {
    const a = await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') });
    const b = await call('emp2', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp1') });
    expect(a.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    expect(a.body.members.map((m: any) => m.name).sort()).toEqual(['Eli Employee', 'Eve Employee']);
  });

  it('cannot chat with yourself, an Agent, a customer or someone disabled', async () => {
    for (const other of ['emp1', 'agent', 'cust', 'off']) expect((await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id(other) })).status).toBe(400);
  });

  it('groups: members must be staff, and the owner is whoever made it', async () => {
    expect((await call('emp1', 'POST', '/chat/conversations', { kind: 'group', title: 'Bad', memberIds: [id('emp2'), id('agent')] })).status).toBe(400);
    expect((await call('emp1', 'POST', '/chat/conversations', { kind: 'group', title: '  ', memberIds: [id('emp2')] })).status).toBe(400);
    const g = await call('emp1', 'POST', '/chat/conversations', { kind: 'group', title: 'Ops team', memberIds: [id('emp2'), id('admin')] });
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ kind: 'group', title: 'Ops team', createdById: id('emp1') });
    expect(g.body.members).toHaveLength(3);
    // the creator, the people added and nobody else sees it
    expect((await call('emp2', 'GET', '/chat/conversations')).body.some((c: any) => c.id === g.body.id)).toBe(true);
    expect((await call('sa', 'GET', '/chat/conversations')).body.some((c: any) => c.id === g.body.id)).toBe(false);
  });

  it('group management: owner or Admin renames; members add; leaving and removing follow the rules', async () => {
    const g = (await call('emp1', 'POST', '/chat/conversations', { kind: 'group', title: 'Rename me', memberIds: [id('emp2'), id('admin')] })).body;
    expect((await call('emp2', 'PATCH', `/chat/conversations/${g.id}`, { title: 'Nope' })).status).toBe(403);
    expect((await call('emp1', 'PATCH', `/chat/conversations/${g.id}`, { title: 'Renamed' })).body.title).toBe('Renamed');
    expect((await call('admin', 'PATCH', `/chat/conversations/${g.id}`, { title: 'By admin' })).body.title).toBe('By admin');
    expect((await call('emp2', 'POST', `/chat/conversations/${g.id}/members`, { userIds: [id('sa')] })).body.members).toHaveLength(4);
    expect((await call('emp2', 'POST', `/chat/conversations/${g.id}/members`, { userIds: [id('agent')] })).status).toBe(400);
    expect((await call('emp2', 'DELETE', `/chat/conversations/${g.id}/members/${id('sa')}`)).status).toBe(403);
    expect((await call('emp1', 'DELETE', `/chat/conversations/${g.id}/members/${id('sa')}`)).status).toBe(200);
    expect((await call('sa', 'GET', `/chat/conversations/${g.id}/messages`)).status).toBe(404);
    expect((await call('emp2', 'DELETE', `/chat/conversations/${g.id}/members/${id('emp2')}`)).status).toBe(200); // leaves
    const direct = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') })).body;
    expect((await call('emp1', 'DELETE', `/chat/conversations/${direct.id}/members/${id('emp1')}`)).status).toBe(400);
  });
});

describe('messages', () => {
  let conv: string;
  beforeAll(async () => { conv = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') })).body.id; });

  it('are saved, ordered, shown to both people and to nobody else', async () => {
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'first' })).status).toBe(200);
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: '  second  ' })).body.body).toBe('second');
    const h = await call('emp2', 'GET', `/chat/conversations/${conv}/messages`);
    expect(h.body.messages.map((m: any) => m.body)).toEqual(['first', 'second']);
    expect(h.body.messages[0]).toMatchObject({ senderName: 'Eve Employee', kind: 'text', deleted: false });
    expect((await call('admin', 'GET', `/chat/conversations/${conv}/messages`)).status).toBe(404);
    expect((await call('admin', 'POST', `/chat/conversations/${conv}/messages`, { body: 'sneaky' })).status).toBe(404);
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, {})).status).toBe(400);
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'x'.repeat(4001) })).status).toBe(400);
  });

  it('count as unread for the other person until they read them', async () => {
    const before = (await call('emp2', 'GET', '/chat/conversations')).body.find((c: any) => c.id === conv);
    expect(before.unread).toBeGreaterThanOrEqual(2);
    expect(before.lastMessage.body).toBe('second');
    expect((await call('emp1', 'GET', '/chat/conversations')).body.find((c: any) => c.id === conv).unread).toBe(0); // your own never count
    await call('emp2', 'POST', `/chat/conversations/${conv}/read`);
    expect((await call('emp2', 'GET', '/chat/conversations')).body.find((c: any) => c.id === conv).unread).toBe(0);
  });

  it('pages back through history', async () => {
    for (let i = 0; i < 5; i++) await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: `page ${i}` });
    const latest = await call('emp2', 'GET', `/chat/conversations/${conv}/messages?limit=3`);
    expect(latest.body.messages).toHaveLength(3);
    expect(latest.body.hasMore).toBe(true);
    const older = await call('emp2', 'GET', `/chat/conversations/${conv}/messages?limit=3&before=${encodeURIComponent(latest.body.messages[0].createdAt)}`);
    expect(older.body.messages.every((m: any) => m.createdAt < latest.body.messages[0].createdAt)).toBe(true);
  });

  it('can be deleted by the sender or an Admin, not by the other person', async () => {
    const m = (await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'oops' })).body;
    expect((await call('emp2', 'DELETE', `/chat/messages/${m.id}`)).status).toBe(403);
    expect((await call('emp1', 'DELETE', `/chat/messages/${m.id}`)).status).toBe(200);
    const shown = (await call('emp2', 'GET', `/chat/conversations/${conv}/messages?limit=100`)).body.messages.find((x: any) => x.id === m.id);
    expect(shown).toMatchObject({ deleted: true, body: null });
    expect((await db.getRepository(ChatMessage).findOneByOrFail({ id: m.id })).body).toBeNull();
  });
});

describe('seen receipts', () => {
  const reads = async (who: string, conv: string) => (await call(who, 'GET', '/chat/conversations')).body.find((c: any) => c.id === conv).reads;

  it('tell the sender when the other person has read, live and after a reload', async () => {
    const conv = (await call('sa', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp1') })).body.id;
    const m = (await call('sa', 'POST', `/chat/conversations/${conv}/messages`, { body: 'seen this?' })).body;
    expect((await reads('sa', conv))[id('emp1')]).toBeUndefined();
    const sender = await live('sa');
    const reader = await live('emp1');
    await call('emp1', 'POST', `/chat/conversations/${conv}/read`);
    const seen = await sender.until((e) => e.type === 'seen' && e.conversationId === conv);
    expect(seen.userId).toBe(id('emp1'));
    expect(seen.at >= m.createdAt).toBe(true);
    expect((await reads('sa', conv))[id('emp1')]).toBe(seen.at);
    await reader.until((e) => e.type === 'read' && e.conversationId === conv);
    expect(sender.events.some((e) => e.type === 'read' && e.conversationId === conv)).toBe(false); // or their own unread count would clear
    sender.close();
    reader.close();
  });

  it('do not say a person just added to a group has read what came before', async () => {
    const conv = (await call('emp1', 'POST', '/chat/conversations', { kind: 'group', title: 'Late', memberIds: [id('emp2')] })).body.id;
    await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'before' });
    await call('emp1', 'POST', `/chat/conversations/${conv}/members`, { userIds: [id('sa')] });
    expect((await reads('emp1', conv))[id('sa')]).toBeUndefined();
  });
});

describe('editing', () => {
  let conv: string;
  const say = async (who: string, body: string) => (await call(who, 'POST', `/chat/conversations/${conv}/messages`, { body })).body;
  const edit = (who: string, mid: string, body: string) => call(who, 'PATCH', `/chat/messages/${mid}`, { body });
  beforeAll(async () => { conv = (await call('admin', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') })).body.id; });

  it('changes your last message for everyone, even after a reply', async () => {
    const m = await say('admin', 'helo');
    await say('emp2', 'hi');
    const other = await live('emp2');
    const r = await edit('admin', m.id, ' hello ');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ body: 'hello', createdAt: m.createdAt });
    expect(r.body.editedAt).toBeTruthy();
    expect((await other.until((e) => e.type === 'message:edited')).message.body).toBe('hello');
    other.close();
    const shown = (await call('emp2', 'GET', `/chat/conversations/${conv}/messages`)).body.messages.find((x: any) => x.id === m.id);
    expect(shown).toMatchObject({ body: 'hello', editedAt: r.body.editedAt });
  });

  it('is refused for an older message, someone else, an outsider, a blank text, a deleted message and after an hour', async () => {
    const old = await say('admin', 'one');
    const last = await say('admin', 'two');
    expect((await edit('admin', old.id, 'x')).status).toBe(400);
    expect((await edit('emp2', last.id, 'x')).status).toBe(403);
    expect((await edit('sa', last.id, 'x')).status).toBe(404);
    expect((await edit('admin', last.id, '  ')).status).toBe(400);
    await db.getRepository(ChatMessage).update({ id: last.id }, { createdAt: new Date(Date.now() - 61 * 60_000) });
    await db.getRepository(ChatMessage).delete({ id: old.id });
    expect((await edit('admin', last.id, 'x')).body.message).toMatch(/too old/);
    const gone = await say('admin', 'three');
    await call('admin', 'DELETE', `/chat/messages/${gone.id}`);
    expect((await edit('admin', gone.id, 'x')).status).toBe(400);
  });
});

describe('searching inside a conversation', () => {
  it('finds words in messages and file names, only for people in it', async () => {
    const conv = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('admin') })).body.id;
    await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'Canara bank visit at 4' });
    await call('admin', 'POST', `/chat/conversations/${conv}/messages`, { body: 'Please send the quotation' });
    const hit = await call('admin', 'GET', `/chat/conversations/${conv}/search?q=CANARA`);
    expect(hit.body.messages.map((m: any) => m.body)).toEqual(['Canara bank visit at 4']);
    expect((await call('admin', 'GET', `/chat/conversations/${conv}/search?q=zzzz`)).body.messages).toEqual([]);
    expect((await call('admin', 'GET', `/chat/conversations/${conv}/search?q=a`)).body.messages).toEqual([]); // too short to search
    expect((await call('emp2', 'GET', `/chat/conversations/${conv}/search?q=canara`)).status).toBe(404);
    expect((await call('agent', 'GET', `/chat/conversations/${conv}/search?q=canara`)).status).toBe(403);
  });
});

describe('sharing files', () => {
  let conv: string;
  const upload = async (who: string, contentType: string, bytes: Buffer, c = conv) => {
    const u = await call(who, 'POST', `/chat/conversations/${c}/attachments/upload-url`, { contentType, size: bytes.length });
    if (u.status !== 200) return { u };
    const put = await fetch(u.body.uploadUrl, { method: 'PUT', body: bytes });
    return { u, put };
  };
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
  const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(64)]);
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(64)]);
  const doc = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(64)]);

  beforeAll(async () => { conv = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') })).body.id; });

  it.each([
    ['application/pdf', 'brief.pdf', pdf, 'file'],
    ['image/png', 'photo.png', png, 'image'],
    ['video/mp4', 'clip.mp4', mp4, 'video'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'notes.docx', docx, 'file'],
    ['application/msword', 'old.doc', doc, 'file'],
    ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'rates.xlsx', docx, 'file'],
    ['application/vnd.ms-excel', 'rates.xls', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)]), 'file'],
  ])('%s goes up, is sent, and the other person can open it', async (type, fileName, bytes, kind) => {
    const { u, put } = await upload('emp1', type, bytes);
    expect(u.status).toBe(200);
    expect(u.body.key).toMatch(new RegExp(`^chat/${conv}/[0-9a-f-]{36}\\.`));
    expect(put!.status).toBe(200);
    const sent = await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'see attached', attachment: { key: u.body.key, fileName, size: bytes.length, contentType: type } });
    expect(sent.status).toBe(200);
    expect(sent.body.attachment).toEqual({ fileName, size: bytes.length, contentType: type, kind });
    expect(JSON.stringify(sent.body)).not.toContain(u.body.key); // the storage key never leaves the server
    const link = await call('emp2', 'GET', `/chat/messages/${sent.body.id}/attachment-url`);
    expect(link.status).toBe(200);
    const file = await fetch(link.body.url);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe(type);
    expect(Buffer.from(await file.arrayBuffer()).equals(bytes)).toBe(true);
    expect((await call('admin', 'GET', `/chat/messages/${sent.body.id}/attachment-url`)).status).toBe(404); // not in the conversation
    expect((await call('agent', 'GET', `/chat/messages/${sent.body.id}/attachment-url`)).status).toBe(403);
  });

  it('refuses types that are not allowed, and files that are not what they claim to be', async () => {
    for (const t of ['application/zip', 'application/x-msdownload', 'image/svg+xml', 'text/html']) {
      expect((await call('emp1', 'POST', `/chat/conversations/${conv}/attachments/upload-url`, { contentType: t, size: 100 })).status).toBe(400);
    }
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/attachments/upload-url`, { contentType: 'application/pdf', size: 26 * 1024 * 1024 })).status).toBe(400);
    const { put } = await upload('emp1', 'application/pdf', Buffer.from('MZ this is really a program'));
    expect(put!.status).toBe(400);
    expect((await call('agent', 'POST', `/chat/conversations/${conv}/attachments/upload-url`, { contentType: 'application/pdf', size: 100 })).status).toBe(403);
    expect((await call('admin', 'POST', `/chat/conversations/${conv}/attachments/upload-url`, { contentType: 'application/pdf', size: 100 })).status).toBe(404);
  });

  it('a file reference cannot be borrowed from another conversation, reused, or made up', async () => {
    const other = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('admin') })).body.id;
    const { u } = await upload('emp1', 'application/pdf', pdf, other);
    const att = { key: u.body.key, fileName: 'x.pdf', size: pdf.length, contentType: 'application/pdf' };
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { attachment: att })).status).toBe(400); // other conversation's key
    expect((await call('emp1', 'POST', `/chat/conversations/${other}/messages`, { attachment: att })).status).toBe(200);
    expect((await call('emp1', 'POST', `/chat/conversations/${other}/messages`, { attachment: att })).status).toBe(400); // already sent
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { attachment: { ...att, key: `chat/${conv}/../../etc/passwd.pdf` } })).status).toBe(400);
    // a well-formed key for a file that was never uploaded
    expect((await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { attachment: { ...att, key: `chat/${conv}/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}.pdf` } })).status).toBe(400);
  });
});

describe('live updates', () => {
  it('a new message reaches the other person at once, and presence and typing are shared', async () => {
    const conv = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') })).body.id;
    const a = await live('emp1');
    const b = await live('emp2');
    expect(b.events.find((e) => e.type === 'ready').online).toEqual(expect.arrayContaining([id('emp1'), id('emp2')]));
    await a.until((e) => e.type === 'presence' && e.userId === id('emp2') && e.online);
    await call('emp1', 'POST', `/chat/conversations/${conv}/messages`, { body: 'ping' });
    const got = await b.until((e) => e.type === 'message:new' && e.message.body === 'ping');
    expect(got.message.conversationId).toBe(conv);
    a.send({ type: 'typing', conversationId: conv });
    expect(await b.until((e) => e.type === 'typing')).toMatchObject({ conversationId: conv, userId: id('emp1'), name: 'Eve Employee' });
    const outsider = await live('admin');
    outsider.send({ type: 'typing', conversationId: conv });
    await new Promise((r) => setTimeout(r, 200));
    expect(b.events.filter((e) => e.type === 'typing' && e.userId === id('admin'))).toHaveLength(0);
    expect(outsider.events.some((e) => e.type === 'message:new')).toBe(false);
    a.close();
    await b.until((e) => e.type === 'presence' && e.userId === id('emp1') && e.online === false);
  });

  it('Agents, customers, wrong origins, bad tokens and silence are all turned away', async () => {
    for (const who of ['agent', 'cust', 'off']) { const l = new Live(who); opened.push(l); expect(await l.closedWith()).toBe(4403); }
    const bad = new Live('emp1', 'not-a-token'); opened.push(bad);
    expect(await bad.closedWith()).toBe(4403);
    const wrongOrigin = new Live('emp1', undefined, 'http://evil.example'); opened.push(wrongOrigin);
    expect([-1, 1006]).toContain(await wrongOrigin.closedWith()); // refused before the connection was even upgraded
    expect(wrongOrigin.events).toHaveLength(0);
  });

  it('a fresh token on an open connection keeps it; someone else\'s token closes it', async () => {
    const l = await live('emp1');
    l.send({ type: 'auth', token: jwt.sign({ sub: id('emp1'), roles: [Role.Employee], permissions: [] }) });
    await l.until((e) => e.type === 'renewed');
    l.send({ type: 'auth', token: people.emp2.token });
    expect(await l.closedWith()).toBe(4403);
  });
});

describe('calls', () => {
  let conv: string;
  const callLog = async () => (await call('emp1', 'GET', `/chat/conversations/${conv}/messages?limit=100`)).body.messages.filter((m: any) => m.kind === 'call');
  beforeAll(async () => { conv = (await call('emp1', 'POST', '/chat/conversations', { kind: 'direct', userId: id('emp2') })).body.id; });

  it('ring, answer, exchange the hand-shake, hang up, and leave a line in the chat', async () => {
    const a = await live('emp1');
    const b = await live('emp2');
    a.send({ type: 'call:start', conversationId: conv, mode: 'video' });
    const started = await a.until((e) => e.type === 'call:started');
    const incoming = await b.until((e) => e.type === 'call:incoming');
    expect(incoming).toMatchObject({ callId: started.callId, mode: 'video', from: { id: id('emp1'), name: 'Eve Employee' }, isGroup: false });
    expect((await call('emp2', 'GET', '/chat/conversations')).body.find((c: any) => c.id === conv).activeCall).toMatchObject({ callId: started.callId, participantIds: [id('emp1')] });

    b.send({ type: 'call:join', callId: started.callId });
    expect(await b.until((e) => e.type === 'call:joined')).toMatchObject({ peers: [id('emp1')] });
    await a.until((e) => e.type === 'call:peer-joined' && e.userId === id('emp2'));
    b.send({ type: 'call:signal', callId: started.callId, to: id('emp1'), data: { sdp: { type: 'offer', sdp: 'v=0' } } });
    expect(await a.until((e) => e.type === 'call:signal')).toMatchObject({ from: id('emp2'), data: { sdp: { type: 'offer' } } });
    a.send({ type: 'call:media', callId: started.callId, audio: false, video: true });
    expect(await b.until((e) => e.type === 'call:media')).toMatchObject({ userId: id('emp1'), audio: false, video: true });

    a.send({ type: 'call:leave', callId: started.callId });
    expect(await b.until((e) => e.type === 'call:ended')).toMatchObject({ status: 'ended' });
    await a.until((e) => e.type === 'call:ended');
    const line = await b.until((e) => e.type === 'message:new' && e.message.kind === 'call');
    expect(line.message.meta).toMatchObject({ mode: 'video', status: 'ended', startedById: id('emp1') });
    expect((await callLog()).length).toBeGreaterThanOrEqual(1);
    expect((await call('emp2', 'GET', '/chat/conversations')).body.find((c: any) => c.id === conv).activeCall).toBeNull();
  });

  it('declining is logged as declined; a non-member cannot call or join', async () => {
    const a = await live('emp1');
    const b = await live('emp2');
    const x = await live('admin'); // not in this conversation
    x.send({ type: 'call:start', conversationId: conv, mode: 'audio' });
    expect(await x.until((e) => e.type === 'call:error')).toMatchObject({ error: 'not-a-member' });
    a.send({ type: 'call:start', conversationId: conv, mode: 'audio' });
    const started = await a.until((e) => e.type === 'call:started' && !a.events.slice(0, a.events.indexOf(e)).some((p) => p.type === 'call:started' && p.callId === e.callId) && e.mode === 'audio');
    x.events.length = 0;
    x.send({ type: 'call:join', callId: started.callId });
    expect(await x.until((e) => e.type === 'call:error')).toMatchObject({ error: 'not-a-member' });
    await b.until((e) => e.type === 'call:incoming' && e.callId === started.callId);
    b.send({ type: 'call:decline', callId: started.callId });
    expect(await a.until((e) => e.type === 'call:ended' && e.callId === started.callId)).toMatchObject({ status: 'declined' });
  });

  it('closing the browser mid-call hangs up for the other person', async () => {
    const a = await live('emp1');
    const b = await live('emp2');
    a.send({ type: 'call:start', conversationId: conv, mode: 'audio' });
    const s = await a.until((e) => e.type === 'call:started' && e.callId && !a.events.some((p) => p.type === 'call:ended' && p.callId === e.callId));
    await b.until((e) => e.type === 'call:incoming' && e.callId === s.callId);
    b.send({ type: 'call:join', callId: s.callId });
    await b.until((e) => e.type === 'call:joined' && e.callId === s.callId);
    a.ws.terminate();
    expect(await b.until((e) => e.type === 'call:ended' && e.callId === s.callId)).toMatchObject({ status: 'ended' });
  });

  it('a group call lets several people in and relays between each pair', async () => {
    const g = (await call('emp1', 'POST', '/chat/conversations', { kind: 'group', title: 'Standup', memberIds: [id('emp2'), id('admin'), id('sa')] })).body.id;
    const [a, b, c] = [await live('emp1'), await live('emp2'), await live('admin')];
    a.send({ type: 'call:start', conversationId: g, mode: 'video' });
    const s = await a.until((e) => e.type === 'call:started');
    for (const l of [b, c]) await l.until((e) => e.type === 'call:incoming' && e.callId === s.callId && e.isGroup && e.title === 'Standup');
    b.send({ type: 'call:join', callId: s.callId });
    await b.until((e) => e.type === 'call:joined');
    c.send({ type: 'call:join', callId: s.callId });
    const joined = await c.until((e) => e.type === 'call:joined');
    expect(joined.peers.sort()).toEqual([id('emp1'), id('emp2')].sort());
    await b.until((e) => e.type === 'call:peer-joined' && e.userId === id('admin'));
    c.send({ type: 'call:signal', callId: s.callId, to: id('emp2'), data: { candidate: { candidate: 'x' } } });
    expect(await b.until((e) => e.type === 'call:signal')).toMatchObject({ from: id('admin') });
    b.send({ type: 'call:leave', callId: s.callId });
    await a.until((e) => e.type === 'call:peer-left' && e.userId === id('emp2'));
    expect(c.events.some((e) => e.type === 'call:ended')).toBe(false); // two are still talking
  });
});
