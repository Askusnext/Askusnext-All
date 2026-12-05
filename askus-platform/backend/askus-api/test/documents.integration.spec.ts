/**
 * Staff Documents library, end to end against a real Postgres (database `askus_documents_test`, dropped and
 * recreated on every run) and the real Nest app. Files go to the local private-uploads folder (R2 is switched off).
 */
import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Client } from 'pg';
import { Role } from '../src/common/roles';
import { User } from '../src/identity/identity.entities';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_documents_test';
const baseUrl = new URL(process.env.DATABASE_URL!);
const testUrl = (() => {
  const u = new URL(baseUrl.toString());
  u.pathname = `/${TEST_DB}`;
  return u.toString();
})();

let app: INestApplication;
let base: string;
const people: Record<string, { id: string; token: string }> = {};

async function call(who: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body instanceof FormData || body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(who ? { Authorization: `Bearer ${people[who].token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? ((await res.json()) as any) : Buffer.from(await res.arrayBuffer()) };
}

const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const mp4Bytes = Buffer.concat([Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]), Buffer.alloc(4000, 7)]);

function form(fileName: string, bytes: Buffer, fields: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append('file', new Blob([bytes]), fileName);
  return f;
}

beforeAll(async () => {
  // TEST_DB_ADMIN_URL: a login allowed to create databases, when the app's own login is not (the test database is
  // then handed to the app's login).
  const admin = new Client({ connectionString: process.env.TEST_DB_ADMIN_URL || new URL('/postgres', baseUrl).toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB} OWNER "${decodeURIComponent(baseUrl.username)}"`);
  await admin.end();

  Object.assign(process.env, {
    DATABASE_URL: testUrl, NODE_ENV: 'test', DISABLE_RATE_LIMIT: 'true', DUMMY_OTP_CODE: '', SUPER_ADMIN_IDENTIFIER: '', ADMIN_IDENTIFIER: '',
    R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET: '', PRESENCE_DISABLE_EXPIRY: 'true',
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
  base = `${await app.getUrl()}`.replace('[::1]', '127.0.0.1').replace('//[::]', '//127.0.0.1') + '/api';
  const jwt = app.get(JwtService);
  const users = app.get(getRepositoryToken(User));
  for (const [key, name, role] of [
    ['sa', 'Sam Super', Role.SuperAdmin], ['admin', 'Alice Admin', Role.Admin],
    ['emp1', 'Eve Employee', Role.Employee], ['emp2', 'Eli Employee', Role.Employee],
    ['agent', 'Ann Agent', Role.Agent], ['customer', 'Cara Customer', Role.Customer], ['taxiAdmin', 'Tom Taxi', Role.TaxiAdmin],
  ] as const) {
    const row = await users.save(users.create({ fullName: name, email: `${key}@test.local`, roles: [role], permissions: [], isActive: true, approvalStatus: 'APPROVED' }));
    people[key] = { id: row.id, token: jwt.sign({ sub: row.id, roles: [role], permissions: [], name }) };
  }
}, 900_000);

afterAll(async () => {
  await app?.close();
});

describe('staff Documents library', () => {
  let folderId: string;
  let subId: string;
  let pdfId: string;
  let videoId: string;

  it('is closed to Agents, Customers, product admins and anyone not signed in', async () => {
    expect((await call(null, 'GET', '/documents/browse')).status).toBe(401);
    for (const who of ['agent', 'customer', 'taxiAdmin']) {
      expect({ who, status: (await call(who, 'GET', '/documents/browse')).status }).toEqual({ who, status: 403 });
      expect({ who, status: (await call(who, 'POST', '/documents/folders', { name: 'X' })).status }).toEqual({ who, status: 403 });
    }
  });

  it('any staff member creates nested folders; breadcrumbs follow the path', async () => {
    const top = await call('emp1', 'POST', '/documents/folders', { name: 'Insurance' });
    expect(top.status).toBe(201);
    folderId = top.body.id;
    expect(top.body.createdByName).toBe('Eve Employee');
    const sub = await call('admin', 'POST', '/documents/folders', { name: 'Claims', parentId: folderId });
    subId = sub.body.id;
    expect((await call('emp2', 'POST', '/documents/folders', { name: 'claims', parentId: folderId })).status).toBe(409);
    const view = await call('emp2', 'GET', `/documents/browse?folderId=${subId}`);
    expect(view.body.breadcrumbs.map((b: any) => b.name)).toEqual(['Insurance', 'Claims']);
    const root = await call('emp2', 'GET', '/documents/browse');
    expect(root.body.folders.find((f: any) => f.id === folderId)).toMatchObject({ folderCount: 1, itemCount: 0, canEdit: false, canDelete: false });
    expect(root.body.rights.canManage).toBe(false);
  });

  it('a folder cannot be moved inside its own sub-folder', async () => {
    expect((await call('emp1', 'PATCH', `/documents/folders/${folderId}`, { parentId: subId })).status).toBe(400);
  });

  it('an Employee uploads a PDF and every staff member can read it in the app', async () => {
    const up = await call('emp1', 'POST', '/documents/items/upload', form('Claim guide.pdf', pdfBytes, { folderId: subId, title: 'Claim guide' }));
    expect(up.status).toBe(201);
    pdfId = up.body.id;
    expect(up.body).toMatchObject({ kind: 'file', format: 'pdf', version: 1, createdByName: 'Eve Employee', canEdit: true, canDownload: false, canDelete: false });
    expect(up.body.storageKey).toBeUndefined();
    const content = await call('emp2', 'GET', `/documents/items/${pdfId}/content`);
    expect(content.status).toBe(200);
    expect(content.headers.get('content-disposition')).toBe('inline');
    expect(content.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.compare(content.body as Buffer, pdfBytes)).toBe(0);
  });

  it('refuses files that are not PDF, Word or video, or whose content does not match', async () => {
    expect((await call('emp1', 'POST', '/documents/items/upload', form('virus.exe', pdfBytes))).status).toBe(400);
    expect((await call('emp1', 'POST', '/documents/items/upload', form('fake.pdf', Buffer.from('hello world')))).status).toBe(400);
  });

  it('Employees cannot download or delete, even by calling the API directly', async () => {
    expect((await call('emp1', 'GET', `/documents/items/${pdfId}/download`)).status).toBe(403);
    expect((await call('emp1', 'DELETE', `/documents/items/${pdfId}`)).status).toBe(403);
    expect((await call('emp1', 'DELETE', `/documents/folders/${subId}`)).status).toBe(403);
  });

  it('an Employee edits only what they created', async () => {
    expect((await call('emp2', 'PATCH', `/documents/items/${pdfId}`, { title: 'Hijacked' })).status).toBe(403);
    expect((await call('emp2', 'PUT', `/documents/items/${pdfId}/file`, form('x.pdf', pdfBytes))).status).toBe(403);
    expect((await call('emp2', 'PATCH', `/documents/folders/${folderId}`, { name: 'Mine now' })).status).toBe(403);
    const ok = await call('emp1', 'PATCH', `/documents/items/${pdfId}`, { title: 'Claim guide 2026' });
    expect(ok.status).toBe(200);
    expect(ok.body.title).toBe('Claim guide 2026');
  });

  it('a new file makes a new version with a history note', async () => {
    const r = await call('emp1', 'PUT', `/documents/items/${pdfId}/file`, form('Claim guide v2.pdf', pdfBytes, { changeNote: 'Added cashless steps' }));
    expect(r.status).toBe(200);
    expect(r.body.version).toBe(2);
    expect(r.body.history.map((h: any) => [h.version, h.changeNote, h.editedByName])).toEqual([[2, 'Added cashless steps', 'Eve Employee'], [1, 'First version', 'Eve Employee']]);
    expect(r.body.history.every((h: any) => h.downloadable === false && h.storageKey === undefined)).toBe(true);
  });

  it('Admins and Super Admins download the file and older versions', async () => {
    for (const who of ['admin', 'sa']) {
      const d = await call(who, 'GET', `/documents/items/${pdfId}/download`);
      expect(d.status).toBe(200);
      expect(d.headers.get('content-disposition')).toBe('attachment; filename="Claim guide v2.pdf"');
    }
    const item = await call('admin', 'GET', `/documents/items/${pdfId}`);
    expect(item.body).toMatchObject({ canDownload: true, canDelete: true, canCopy: true, canEdit: true });
    const first = item.body.history.find((h: any) => h.version === 1);
    expect(first.downloadable).toBe(true);
    expect((await call('admin', 'GET', `/documents/items/${pdfId}/download?versionId=${first.id}`)).status).toBe(200);
    expect((await call('emp1', 'GET', `/documents/items/${pdfId}/download?versionId=${first.id}`)).status).toBe(403);
  });

  it('a Word file is shown as read-only text, never as the file itself', async () => {
    const up = await call('emp2', 'POST', '/documents/items/upload', form('Process.docx', readFileSync(join(__dirname, 'fixtures', 'sample.docx')), { folderId }));
    expect(up.status).toBe(201);
    expect(up.body.title).toBe('Process');
    const p = await call('emp1', 'GET', `/documents/items/${up.body.id}/preview`);
    expect(p.body.html).toContain('<p>Askus claim process</p>');
    expect((await call('emp1', 'GET', `/documents/items/${up.body.id}/content`)).status).toBe(400);
  });

  it('notes keep their text history', async () => {
    const n = await call('emp2', 'POST', '/documents/items/note', { title: 'Office timings', body: 'Opens at 9.', folderId });
    expect(n.status).toBe(201);
    const e = await call('emp2', 'PATCH', `/documents/items/${n.body.id}`, { body: 'Opens at 9.30.', changeNote: 'New time' });
    expect(e.body.version).toBe(2);
    expect((await call('emp1', 'GET', `/documents/items/${n.body.id}/preview`)).body.html).toBe('<p>Opens at 9.30.</p>');
  });

  it('videos play in the app for Employees but cannot be opened or saved through the link', async () => {
    const up = await call('emp1', 'POST', '/documents/items/upload', form('Training.mp4', mp4Bytes, { folderId }));
    expect(up.status).toBe(201);
    videoId = up.body.id;
    expect(up.body.kind).toBe('video');
    const { token } = (await call('emp2', 'POST', `/documents/items/${videoId}/stream-token`)).body;
    const url = `/documents/items/${videoId}/stream?t=${encodeURIComponent(token)}`;
    const played = await call(null, 'GET', url, undefined, { Range: 'bytes=0-99', 'Sec-Fetch-Dest': 'video' });
    expect(played.status).toBe(206);
    expect(played.headers.get('content-range')).toBe(`bytes 0-99/${mp4Bytes.length}`);
    expect((played.body as Buffer).length).toBe(100);
    // Opened in a tab, saved as a download, or fetched by a script: refused for an Employee.
    for (const dest of ['document', 'empty', undefined]) {
      const r = await call(null, 'GET', url, undefined, dest ? { 'Sec-Fetch-Dest': dest } : {});
      expect({ dest, status: r.status }).toEqual({ dest, status: 403 });
    }
    // A token is tied to one video, and cannot be forged.
    expect((await call(null, 'GET', `/documents/items/${pdfId}/stream?t=${encodeURIComponent(token)}`, undefined, { 'Sec-Fetch-Dest': 'video' })).status).toBe(403);
    expect((await call(null, 'GET', `/documents/items/${videoId}/stream?t=${encodeURIComponent(token.replace(/\.0\./, '.1.'))}`)).status).toBe(403);
    // An Admin's link works anywhere.
    const adminToken = (await call('admin', 'POST', `/documents/items/${videoId}/stream-token`)).body.token;
    expect((await call(null, 'GET', `/documents/items/${videoId}/stream?t=${encodeURIComponent(adminToken)}`)).status).toBe(200);
    expect((await call('agent', 'POST', `/documents/items/${videoId}/stream-token`)).status).toBe(403);
  });

  it('search finds documents and folders by name anywhere, with where they live', async () => {
    const r = await call('emp2', 'GET', '/documents/search?q=claim');
    expect(r.body.folders.map((f: any) => f.name)).toEqual(['Claims']);
    expect(r.body.items.map((i: any) => [i.title, i.location])).toEqual([['Claim guide 2026', 'Insurance / Claims']]);
    expect((await call('emp2', 'GET', '/documents/search?q=&kind=video')).body.items.map((i: any) => i.title)).toEqual(['Training']);
  });

  it('Admins delete documents; a folder only once it is empty', async () => {
    expect((await call('admin', 'DELETE', `/documents/folders/${subId}`)).status).toBe(409);
    expect((await call('admin', 'DELETE', `/documents/items/${pdfId}`)).status).toBe(200);
    expect((await call('emp1', 'GET', `/documents/items/${pdfId}`)).status).toBe(404);
    expect((await call('sa', 'DELETE', `/documents/folders/${subId}`)).status).toBe(200);
  });
});
