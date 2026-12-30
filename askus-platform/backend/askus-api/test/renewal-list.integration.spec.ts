/** One month before the policy expires: the calendar entry, and the daily list. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { Meeting, MeetingAttendee, RenewalListSend } from '../src/solutions/calendar.entities';
import { RenewalListService, shortList } from '../src/solutions/renewal-list.service';
import { addMonths, followUpEnds, istDate, renewalsDue, renewalStartDate, renewalStates } from '../src/solutions/renewal-calendar';
import { AuthUser } from '../src/common/access';
import { ensureSchemas } from '../src/common/ensure-schemas';
import { Role } from '../src/common/roles';
import { SnakeNamingStrategy } from '../src/common/snake-naming.strategy';
import { User } from '../src/identity/identity.entities';
import { CounterService } from '../src/solutions/counter.service';
import { Counter, SolutionsCustomer, SolutionsVehicle, Ticket } from '../src/solutions/solutions.entities';
import { TicketAccessService } from '../src/solutions/ticket-access.service';
import { TicketComment, TicketHistory } from '../src/solutions/ticketing.entities';
import { TicketsService } from '../src/solutions/tickets.service';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_renewal_list_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Sam', roles: [Role.SuperAdmin], permissions: [] } as unknown as AuthUser;

let db: DataSource;
let service: TicketsService;

beforeAll(async () => {
  const admin = new Client({ connectionString: at('postgres') });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();
  await ensureSchemas(at(TEST_DB), false);
  db = await new DataSource({
    type: 'postgres', url: at(TEST_DB), namingStrategy: new SnakeNamingStrategy(), uuidExtension: 'pgcrypto',
    entities: [join(__dirname, '../src/**/*.entit*.ts')], synchronize: true,
  }).initialize();
  const repo = (e: never) => db.getRepository(e) as never;
  const access = new TicketAccessService(null as never);
  const counter = new CounterService(repo(Counter as never));
  service = new TicketsService(
    repo(Ticket as never), repo(TicketHistory as never), repo(TicketComment as never), repo(SolutionsCustomer as never), repo(SolutionsVehicle as never),
    repo(User as never), counter, access, { assignee: async () => null, log: async () => undefined, logAmounts: async () => undefined } as never, {} as never,
  );
}, 120_000);

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const sent: Any[] = [];
let outcome = { email: 'sent', sms: 'sent', whatsapp: 'sent' };
let lists: RenewalListService;
let people: Record<string, User>;
const noon = (day: string) => new Date(`${day}T12:00:00+05:30`);

beforeAll(async () => {
  process.env.RENEWAL_LIST_PAUSE_MS = '0';
  const notify = { sendList: async (to: Any, subject: string, full: string, short: Any) => { sent.push({ to: to.email, subject, full, ...short }); return outcome; } };
  lists = new RenewalListService(db.getRepository(Ticket), db.getRepository(User), db.getRepository(RenewalListSend), notify as never);
  const add = (fullName: string, roles: Role[], more = {}) => db.getRepository(User).save(db.getRepository(User).create({ fullName, email: `${fullName}@example.test`, roles, ...more } as Any)) as Any;
  people = { eve: await add('eve', [Role.Employee]), ravi: await add('ravi', [Role.Employee]), gone: await add('gone', [Role.Employee], { isActive: false }), admin: await add('admin', [Role.Admin]), sam: await add('sam', [Role.SuperAdmin]),
    p1: await add('p1', [Role.Agent]), p2: await add('p2', [Role.Agent]), cust: await add('cust', [Role.Customer]) };
}, 60_000);
beforeEach(async () => { sent.length = 0; outcome = { email: 'sent', sms: 'sent', whatsapp: 'sent' }; await db.query('TRUNCATE solutions.tickets, solutions.meetings, solutions.meeting_attendees, solutions.renewal_list_sends CASCADE'); });
afterAll(async () => { await db?.destroy(); });

const ticket = async (vehicleRegNo: string, more: Any = {}) => {
  const { id } = await service.create({ ticketType: 'Insurance', title: 'Bike', customerName: `C-${vehicleRegNo}`, customerMobile: '9000000001', vehicleRegNo, vehicleName: 'Honda Shine' }, user) as Any;
  await db.getRepository(Ticket).update(id, more);
  return id as string;
};
const finished = (reg: string, resolvedDay: string, more: Any = {}) => ticket(reg, { status: 'Resolved', resolvedAt: noon(resolvedDay), createdAt: noon(resolvedDay), newPolicy: { insurer: 'Digit' }, ...more });

it('adds eleven months, keeping to the end of a shorter month', () => {
  expect([addMonths('2026-12-26', 11), addMonths('2026-03-31', 11), addMonths('2027-03-31', 11)]).toEqual(['2027-11-26', '2027-02-28', '2028-02-29']);
});

it('puts a reminder on every employee\'s calendar one month before the policy expires, and a separate one on the partner\'s', async () => {
  const id = await ticket('TN01AA0001', { assignedToId: people.eve.id, referredById: people.p1.id, referredByName: 'p1' });
  const expiry = addMonths(istDate(new Date(Date.now() - 13 * 86_400_000)), 12); // the policy began 13 days before the work was resolved
  await service.update(id, { newPolicy: { insurer: 'Digit', policyNumber: 'P1', expiryDate: expiry, totalPremium: 100 } }, user);
  await service.update(id, { status: 'Resolved', note: 'done', payment: { amount: 100, collectedAmount: 100, paymentStatus: 'Paid', collected: true } }, user);
  const all = await db.getRepository(Meeting).find();
  const by = (prefix: string) => all.filter((m) => m.externalId === `${prefix}${id}`);
  const day = renewalStartDate(expiry);
  expect(by('renewal-start:')).toHaveLength(1);
  expect(by('renewal-start:')[0]).toMatchObject({ userId: people.eve.id });
  expect(istDate(by('renewal-start:')[0].startTime)).toBe(day);
  expect(by('renewal-partner:')).toMatchObject([{ userId: people.p1.id }]);
  expect((await db.getRepository(MeetingAttendee).find()).map((a) => [a.meetingId, a.employeeId, a.email])).toEqual([[by('renewal-start:')[0].id, people.ravi.id, null]]);
});

it('goes by the policy expiry rather than the day of resolving, every day until they renew', async () => {
  const policy = (expiryDate: string) => ({ newPolicy: { insurer: 'Digit', expiryDate }, policy: { expiryDate } });
  const id = await finished('TN01AA0011', '2026-12-30', policy('2027-12-16'));
  await finished('TN01AA0012', '2026-12-30', policy('2029-12-16')); // three years: nothing to renew next year
  const due = async (day: string) => (await lists.dueOn(day)).map((r) => r.ticketId);
  expect([await due('2027-11-15'), await due('2027-11-16'), await due('2027-12-15'), await due('2027-12-16'), await due('2028-02-01')]).toEqual([[], [id], [id], [id], [id]]);
  await finished('TN01AA0013', '2028-02-02', { ...policy('2029-02-01'), vehicleRegNo: 'TN 01 AA 0011' }); // renewed: the next one is a month before the new expiry
  expect([await due('2028-02-03'), await due('2029-01-01')]).toEqual([[], []]);
  expect(await due('2029-01-02')).toHaveLength(1);
});

it('shows the follow-up every day until the renewal is done, and keeps reminding about an expired one', async () => {
  const past = istDate(new Date(Date.now() - 10 * 86_400_000));
  const id = await finished('TN01AA0021', '2025-12-30', { newPolicy: { insurer: 'Digit', expiryDate: past }, policy: { expiryDate: past } });
  const start = noon(past);
  await db.getRepository(Meeting).save(db.getRepository(Meeting).create({ userId: people.eve.id, title: 'Renewal due: TN01AA0021', startTime: start, endTime: start, source: 'manual', externalId: `renewal:${id}` }));
  const state = async () => (await renewalStates(db.manager, [id])).get(id);
  const today = istDate(new Date());
  expect(await state()).toEqual({ doneOn: null, open: true, expiry: past });
  expect(followUpEnds('2026-01-01', await state(), today)).toBe(today);
  expect(await renewalsDue(db.manager, people.eve.id)).toHaveLength(1);
  expect(await renewalsDue(db.manager, people.sam.id)).toHaveLength(0);
  expect(await renewalsDue(db.manager, people.sam.id, true)).toHaveLength(1); // a Super Admin is told about everyone's
  await finished('TN01AA0021', today);
  expect(await state()).toMatchObject({ doneOn: today, open: false });
  expect(await renewalsDue(db.manager, people.eve.id)).toEqual([]);
  // Before the expiry it runs to the expiry; once renewed, to the day before; a deleted work item leaves only the first day.
  expect(followUpEnds('2027-11-16', { doneOn: null, open: true, expiry: '2027-12-16' }, '2027-11-20')).toBe('2027-12-16');
  expect(followUpEnds('2027-11-16', { doneOn: '2027-12-01', open: false, expiry: '2027-12-16' }, '2027-12-05')).toBe('2027-11-30');
  expect(followUpEnds('2027-11-16', undefined)).toBe('2027-11-16');
});

it('without an expiry date, lists a customer from eleven months after resolving, until they renew', async () => {
  const today = '2026-12-26';
  await finished('TN01AA0001', '2026-01-27'); // eleven months are up tomorrow
  const first = await finished('TN01AA0002', '2026-01-26');
  const last = await finished('TN01AA0003', '2025-12-27');
  await finished('TN01AA0004', '2025-12-26', { vehicleRegNo: null }); // no vehicle number: stops after the month
  await finished('TN01AA0005', '2026-01-10', { status: 'Reopened' });
  await finished('TN01AA0006', '2026-01-10');
  expect((await lists.dueOn(today)).map((r) => r.vehicle)).toEqual(['TN01AA0003', 'TN01AA0006', 'TN01AA0002']);
  await finished('TN 01 AA 0006', '2026-12-20'); // renewed
  const open = await ticket('TN01AA0002'); // being worked on: still followed up
  expect(open).toBeTruthy();
  expect((await lists.dueOn(today)).map((r) => r.ticketId)).toEqual([last, first]);
});

it('sends the whole list to every employee and Super Admin, and a partner\'s own to the partner, once a day, every day', async () => {
  await finished('TN01AA0001', '2026-01-10', { referredById: people.p1.id, referredByName: 'p1' });
  await finished('TN01AA0002', '2026-01-11');
  expect(await lists.sendToday(new Date('2026-12-26T09:00:00+05:30'))).toBe(0);
  const [a, b] = await Promise.all([lists.sendToday(noon('2026-12-26')), lists.sendToday(noon('2026-12-26'))]);
  expect(a + b).toBe(4);
  expect(sent.map((s) => s.to).sort()).toEqual(['eve@example.test', 'p1@example.test', 'ravi@example.test', 'sam@example.test']);
  const to = (who: string) => sent.find((s) => s.to === `${who}@example.test`);
  expect(to('eve').full).toContain('TN01AA0002');
  expect(to('sam').full).toBe(to('eve').full);
  expect(to('p1').full).toContain('TN01AA0001');
  expect(to('p1').full + to('p1').sms + to('p1').whatsapp).not.toContain('TN01AA0002');
  expect(to('eve').whatsapp).not.toContain('\n');
  expect(await lists.sendToday(noon('2026-12-26'))).toBe(0);
  expect(await lists.sendToday(noon('2026-12-27'))).toBe(4);
});

it('tries again when every channel failed, but not when some got through', async () => {
  await finished('TN01AA0001', '2026-01-10');
  outcome = { email: 'failed', sms: 'not set up', whatsapp: 'not set up' };
  expect(await lists.sendToday(noon('2026-12-26'))).toBe(0);
  outcome = { email: 'sent', sms: 'not set up', whatsapp: 'not set up' };
  expect(await lists.sendToday(noon('2026-12-26'))).toBe(3);
  expect((await db.getRepository(RenewalListSend).find()).map((s) => s.result)).toEqual(Array(3).fill('email: sent, sms: not set up, whatsapp: not set up'));
  expect(sent).toHaveLength(6);
});

it('fits the phone text to its limit and says how many are left out', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ ticketId: String(i), vehicle: `TN01AA${1000 + i}`, customer: 'Mani', mobile: '9000000001', insurer: '', expiry: '', partnerId: null, partner: null }));
  const text = shortList(items, 450);
  expect(text.length).toBeLessThanOrEqual(450);
  expect(text).toMatch(/40 renewals.*\+\d+ more in your email$/);
});
