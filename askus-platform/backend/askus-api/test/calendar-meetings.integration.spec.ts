/**
 * Meetings with several people, end to end against a real Postgres (database `askus_calendar_test`,
 * dropped and recreated on every run) and the real Nest app.
 */
import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { Role } from '../src/common/roles';
import { User } from '../src/identity/identity.entities';
import { Meeting, MeetingAttendee, TeamMember } from '../src/solutions/calendar.entities';
import { LeadsService } from '../src/solutions/leads.service';
import { Ticket } from '../src/solutions/solutions.entities';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_calendar_test';
const baseUrl = new URL(process.env.DATABASE_URL!);
const testUrl = (() => {
  const u = new URL(baseUrl.toString());
  u.pathname = `/${TEST_DB}`;
  return u.toString();
})();

let app: INestApplication;
let base: string;
let db: DataSource;
const people: Record<string, { id: string; token: string; name: string }> = {};

async function call(who: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${people[who].token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

const id = (who: string) => people[who].id;
const DAY = '2026-12-07'; // a Monday
const add = (who: string, title: string, owner: string, others: string[], extra: Record<string, unknown> = {}, hour = 10) =>
  call(who, 'POST', '/meetings/manual', {
    title, startTime: `${DAY}T${hour}:00:00+05:30`, endTime: `${DAY}T${hour}:30:00+05:30`,
    employeeId: id(owner), attendeeIds: others.map(id), ...extra,
  });
const mine = async (who: string, day = DAY) => (await call(who, 'GET', `/calendar/my-events?from=${day}&to=${day}`)).body.cells[day]?.meetings ?? [];
const gridCell = async (viewer: string, view: 'team-view' | 'org-view', who: string) =>
  (await call(viewer, 'GET', `/calendar/${view}?from=${DAY}&to=${DAY}`)).body.rows.find((r: any) => r.userId === id(who))?.cells[DAY]?.meetings ?? [];
const titled = (list: any[], title: string) => list.filter((m) => m.title === title);

beforeAll(async () => {
  const admin = new Client({ connectionString: new URL('/postgres', baseUrl).toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  Object.assign(process.env, { DATABASE_URL: testUrl, NODE_ENV: 'test', PRESENCE_DISABLE_EXPIRY: 'true', DISABLE_RATE_LIMIT: 'true', DUMMY_OTP_CODE: '', SUPER_ADMIN_IDENTIFIER: '', ADMIN_IDENTIFIER: '' });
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
  db = app.get(DataSource);
  const jwt = app.get(JwtService);
  const users = app.get(getRepositoryToken(User));
  for (const [key, name, role] of [
    ['sa', 'Sam Super', Role.SuperAdmin], ['admin', 'Alice Admin', Role.Admin],
    ['emp1', 'Eve Employee', Role.Employee], ['emp2', 'Eli Employee', Role.Employee],
    ['agent', 'Ann Agent', Role.Agent], ['outsider', 'Omar Outsider', Role.Employee],
  ] as const) {
    const row = await users.save(users.create({ fullName: name, email: `${key}@test.local`, roles: [role], permissions: [], isActive: true, approvalStatus: 'APPROVED' }));
    people[key] = { id: row.id, name, token: jwt.sign({ sub: row.id, roles: [role], permissions: [], name }) };
  }
  const members = db.getRepository(TeamMember);
  await members.save(['admin', 'emp1', 'emp2', 'agent'].map((k) => members.create({ team: 'Software team', userId: id(k) })));
}, 900_000);

afterAll(async () => {
  await app?.close();
});

describe('a meeting with several people', () => {
  it('is saved once and shows once for each person picked, and for nobody else', async () => {
    const r = await add('admin', 'Planning', 'emp1', ['emp2', 'agent']);
    expect(r.status).toBe(200);
    expect(await db.getRepository(Meeting).countBy({ title: 'Planning' })).toBe(1);
    for (const who of ['emp1', 'emp2', 'agent']) {
      const list = titled(await mine(who), 'Planning');
      expect(list).toHaveLength(1);
      expect(list[0].attendees.map((a: any) => a.name).sort()).toEqual(['Ann Agent', 'Eli Employee', 'Eve Employee']);
      expect(titled(await gridCell('admin', 'team-view', who), 'Planning')).toHaveLength(1);
      expect(titled(await gridCell('sa', 'org-view', who), 'Planning')).toHaveLength(1);
    }
    expect(titled(await mine('admin'), 'Planning')).toHaveLength(0);
    expect(titled(await mine('outsider'), 'Planning')).toHaveLength(0);
    // Only the owner among the non-admins may delete it.
    expect(titled(await mine('emp1'), 'Planning')[0].editable).toBe(true);
    expect(titled(await mine('emp2'), 'Planning')[0].editable).toBe(false);
    expect((await call('emp2', 'DELETE', `/meetings/${r.body.id}`)).status).toBe(403);
  });

  it('private: the people in it see the title, everyone else sees Busy', async () => {
    expect((await add('sa', 'Salary talk', 'emp1', ['emp2'], { visibilityScope: 'private' }, 11)).status).toBe(200);
    expect(titled(await mine('emp1'), 'Salary talk')).toHaveLength(1);
    expect(titled(await mine('emp2'), 'Salary talk')).toHaveLength(1);
    for (const who of ['emp1', 'emp2']) {
      const seen = await gridCell('admin', 'team-view', who);
      expect(titled(seen, 'Salary talk')).toHaveLength(0);
      expect(titled(seen, 'Busy')[0].attendees).toEqual([]);
    }
  });

  it('repeats keep every person on every occurrence; editing and "this + later" delete still work', async () => {
    const r = await add('admin', 'Standup', 'admin', ['emp1', 'emp2'], { repeat: 'daily', repeatUntil: '2026-12-09' }, 12);
    expect(r.body.occurrences).toBe(3);
    for (const day of [DAY, '2026-12-08', '2026-12-09']) {
      for (const who of ['admin', 'emp1', 'emp2']) expect(titled(await mine(who, day), 'Standup')).toHaveLength(1);
    }

    expect((await call('admin', 'PUT', `/meetings/${r.body.id}`, { title: 'Daily standup' })).status).toBe(200);
    expect(titled(await mine('emp2'), 'Daily standup')[0].attendees).toHaveLength(3);

    const second = titled(await mine('admin', '2026-12-08'), 'Standup')[0];
    expect((await call('admin', 'DELETE', `/meetings/${second.id}?scope=following`)).status).toBe(200);
    expect(titled(await mine('emp1', '2026-12-08'), 'Standup')).toHaveLength(0);
    expect(titled(await mine('emp1'), 'Daily standup')).toHaveLength(1);
    expect(await db.getRepository(MeetingAttendee).countBy({ meetingId: second.id })).toBe(0);
  });

  it('a one-person meeting is stored as before, with no attendee rows', async () => {
    const r = await add('admin', 'One to one', 'emp1', [], {}, 13);
    expect(r.status).toBe(200);
    expect(await db.getRepository(MeetingAttendee).countBy({ meetingId: r.body.id })).toBe(0);
    expect(titled(await mine('emp1'), 'One to one')).toHaveLength(1);
  });
});

describe('permission applies to every person picked', () => {
  it('an Admin cannot place a meeting on the calendar of someone outside their team', async () => {
    expect((await add('admin', 'Nope', 'outsider', ['emp1'], {}, 14)).status).toBe(403);
    expect(await db.getRepository(Meeting).countBy({ title: 'Nope' })).toBe(0);
  });

  it('an Employee cannot put a meeting on someone else\'s calendar', async () => {
    expect((await add('emp1', 'Nope', 'emp2', [], {}, 14)).status).toBe(403);
  });

  it('any Employee may invite other active staff to a meeting on their own calendar', async () => {
    const r = await add('emp1', 'Catch-up', 'emp1', ['outsider'], {}, 16);
    expect(r.status).toBe(200);
    for (const who of ['emp1', 'outsider']) expect(titled(await mine(who), 'Catch-up')).toHaveLength(1);
  });

  it('rejects someone who is not an active staff member instead of silently dropping them', async () => {
    const res = await call('sa', 'POST', '/meetings/manual', {
      title: 'Ghost', startTime: `${DAY}T15:00:00+05:30`, endTime: `${DAY}T15:30:00+05:30`,
      employeeId: id('emp1'), attendeeIds: ['11111111-1111-4111-8111-111111111111'],
    });
    expect(res.status).toBe(400);
    expect(await db.getRepository(Meeting).countBy({ title: 'Ghost' })).toBe(0);
  });
});

describe('a manual meeting is capped at 60 minutes', () => {
  it('rejects anything longer and accepts exactly an hour', async () => {
    const over = await call('emp1', 'POST', '/meetings/manual', {
      title: 'Too long', startTime: `${DAY}T17:00:00+05:30`, endTime: `${DAY}T18:01:00+05:30`, employeeId: id('emp1'),
    });
    expect(over.status).toBe(400);
    const exact = await call('emp1', 'POST', '/meetings/manual', {
      title: 'Exactly an hour', startTime: `${DAY}T17:00:00+05:30`, endTime: `${DAY}T18:00:00+05:30`, employeeId: id('emp1'),
    });
    expect(exact.status).toBe(200);
  });
});

describe('repeat Monday to Saturday', () => {
  it('skips Sundays and keeps every person on every occurrence', async () => {
    // 2026-12-07 is a Monday; the 14th is the Monday after, so Sunday the 13th must be skipped
    const r = await add('admin', 'Daily sync', 'admin', ['emp1'], { repeat: 'monsat', repeatUntil: '2026-12-14' }, 18);
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    expect(r.body.occurrences).toBe(7);
    expect(titled(await mine('emp1', '2026-12-13'), 'Daily sync')).toHaveLength(0);
    for (const day of ['2026-12-07', '2026-12-12', '2026-12-14']) expect(titled(await mine('emp1', day), 'Daily sync')).toHaveLength(1);
  });
});

describe('adding a video link to a repeating meeting', () => {
  it('can be applied to this meeting only, or to this one and every later one', async () => {
    const r = await add('admin', 'Link series', 'admin', ['emp1'], { repeat: 'daily', repeatUntil: '2026-12-10' }, 19);
    expect(r.status).toBe(200);
    expect(r.body.occurrences).toBe(4);
    const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];
    const ids = await Promise.all(days.map(async (d) => titled(await mine('admin', d), 'Link series')[0].id));
    const link = 'https://meet.google.com/abc-defg-hij';
    // from the second day on
    const res = await call('admin', 'PUT', `/meetings/${ids[1]}?scope=following`, { meetingLink: link });
    expect(res.body.updated).toBe(3);
    const links = await Promise.all(days.map(async (d) => titled(await mine('emp1', d), 'Link series')[0].meetingLink));
    expect(links).toEqual([null, link, link, link]); // every attendee sees it; the first day is untouched
    // only one day
    await call('admin', 'PUT', `/meetings/${ids[0]}`, { meetingLink: 'https://meet.google.com/zzz-zzzz-zzz' });
    expect(titled(await mine('emp1', days[0]), 'Link series')[0].meetingLink).toBe('https://meet.google.com/zzz-zzzz-zzz');
    expect(titled(await mine('emp1', days[1]), 'Link series')[0].meetingLink).toBe(link);
    // an attendee who does not own it cannot change it
    expect((await call('emp1', 'PUT', `/meetings/${ids[2]}`, { meetingLink: 'https://evil.example/x' })).status).toBe(403);
    // and the 60-minute cap holds when editing times too
    expect((await call('admin', 'PUT', `/meetings/${ids[3]}`, { startTime: `${days[3]}T19:00:00+05:30`, endTime: `${days[3]}T21:00:00+05:30` })).status).toBe(400);
  });
});

describe('renewal follow-up', () => {
  it('shows on every day from one month before the expiry until the vehicle is renewed', async () => {
    const tickets = db.getRepository(Ticket);
    const make = (ticketNumber: string, more: object) => tickets.save(tickets.create({ ticketNumber, title: 'Car', status: 'Resolved', ticketType: 'Insurance', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo: 'TN40P2156', ...more } as any)) as any;
    const old = await make('TKT-R1', { policy: { expiryDate: '2027-12-16' } });
    const start = new Date('2027-11-16T10:00:00+05:30');
    await db.getRepository(Meeting).save(db.getRepository(Meeting).create({ userId: id('emp1'), title: 'Renewal follow-up', startTime: start, endTime: new Date(start.getTime() + 1_800_000), source: 'manual', externalId: `renewal-start:${old.id}` }));
    const on = async (day: string) => titled(await mine('emp1', day), 'Renewal follow-up');
    expect(await on('2027-11-15')).toHaveLength(0);
    expect(await on('2027-11-16')).toHaveLength(1);
    expect(await on('2027-12-01')).toMatchObject([{ start: '2027-12-01T04:30:00.000Z', editable: false }]);
    expect(await on('2027-12-16')).toHaveLength(1);
    // Admins see it as well, though it was made for an employee; staff it was not shared with do not.
    const seenBy = async (who: string) => titled(await mine(who, '2027-12-01'), 'Renewal follow-up').length;
    expect([await seenBy('admin'), await seenBy('sa'), await seenBy('agent')]).toEqual([1, 1, 0]);
    await make('TKT-R2', { vehicleRegNo: 'TN 40 P 2156', resolvedAt: new Date('2027-12-01T12:00:00+05:30') });
    expect(await on('2027-11-30')).toHaveLength(1);
    expect(await on('2027-12-01')).toHaveLength(0);
  });
});

describe('what the Super Admin gets to know', () => {
  it('sees changes to staff accounts, business records and articles in Activity', async () => {
    const seen = async () => (await call('sa', 'GET', '/activity')).body.items.map((i: any) => `${i.actorName}: ${i.summary}`) as string[];
    expect((await call('sa', 'PUT', `/users/${id('emp2')}/permissions`, { permissions: ['tickets'] })).status).toBe(200);
    expect((await call('sa', 'DELETE', `/users/${id('outsider')}`)).status).toBe(200);
    const article = await call('admin', 'POST', '/kb', { title: 'How to renew', body: 'Call them.' });
    expect(article.status).toBe(201);
    expect((await call('admin', 'DELETE', `/kb/${article.body.id}`)).status).toBe(200);
    expect(await seen()).toEqual(expect.arrayContaining([
      'Sam Super: Changed the permissions of Eli Employee (permissions: tickets)', 'Sam Super: Deactivated the account of Omar Outsider',
      'Alice Admin: Added the knowledge base article "How to renew"', 'Alice Admin: Deleted the knowledge base article "How to renew"',
    ]));
    const branch = await call('admin', 'POST', '/business/branches', { name: 'Salem' });
    expect(branch.status).toBe(201);
    expect(await seen()).toContainEqual(expect.stringMatching(/^Alice Admin: .*Salem.*: added$/));
    // An Employee does not see them.
    expect(JSON.stringify((await call('emp1', 'GET', '/activity')).body)).not.toContain('Deactivated');
  });

  it('is told about a late lead as well as the person holding it', async () => {
    const told = await (app.get(LeadsService) as any).alertRecipients({ vertical: 'insurance', claimedById: id('emp1') });
    expect(told.map((u: any) => u.id)).toEqual([id('emp1'), id('sa')]);
  });
});
