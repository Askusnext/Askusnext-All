/** What each staff member's Pending Work lists. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { AuthUser } from '../src/common/access';
import { ensureSchemas } from '../src/common/ensure-schemas';
import { Role } from '../src/common/roles';
import { SnakeNamingStrategy } from '../src/common/snake-naming.strategy';
import { AddFollowUpDone1800100000000 } from '../src/migrations/1800100000000-AddFollowUpDone';
import { Meeting } from '../src/solutions/calendar.entities';
import { FollowUpDone } from '../src/solutions/pending-work.entities';
import { PendingWorkService } from '../src/solutions/pending-work.service';
import { addRenewalToCalendar, todayIst } from '../src/solutions/renewal-calendar';
import { RenewalListService } from '../src/solutions/renewal-list.service';
import { Ticket } from '../src/solutions/solutions.entities';
import { TicketAccessService } from '../src/solutions/ticket-access.service';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const TEST_DB = 'askus_pending_work_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const person = (n: number, role = Role.Employee) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, name: `P${n}`, roles: [role], permissions: ['tickets'] }) as unknown as AuthUser;
const eve = person(1), ravi = person(2), sam = person(3, Role.SuperAdmin);
const inDays = (n: number) => new Date(Date.parse(todayIst()) + n * 86_400_000).toISOString().slice(0, 10);

let db: DataSource;
let work: PendingWorkService;
let n = 0;
const add = async (more: Any = {}) => (await db.getRepository(Ticket).save(db.getRepository(Ticket).create({
  ticketNumber: `TKT-${n += 1}`, title: 'x', ticketType: 'General', status: 'Open', customerName: 'Mani', customerMobile: '9000000001', ...more } as Any)) as Any).id as string;
const expiring = (reg: string, days = 10, more: Any = {}) => add({ ticketType: 'Insurance', status: 'Closed', vehicleRegNo: reg, resolvedAt: new Date(Date.now() - 340 * 86_400_000), createdAt: new Date(Date.now() - 350 * 86_400_000), newPolicy: { insurer: 'Digit', expiryDate: inDays(days) }, ...more });

beforeAll(async () => {
  const admin = new Client({ connectionString: at('postgres') });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();
  await ensureSchemas(at(TEST_DB), false);
  db = await new DataSource({ type: 'postgres', url: at(TEST_DB), namingStrategy: new SnakeNamingStrategy(), uuidExtension: 'pgcrypto', entities: [join(__dirname, '../src/**/*.entit*.ts')], synchronize: true }).initialize();
  work = new PendingWorkService(db.getRepository(Ticket), db.getRepository(FollowUpDone), new RenewalListService(db.getRepository(Ticket), null as never, null as never, null as never), new TicketAccessService({ find: async ({ where }: Any) => (where.userId === person(5).id ? [{ team: 'Alphaa Loans' }] : []) } as never));
}, 120_000);
beforeEach(() => db.query('TRUNCATE solutions.tickets, solutions.meetings, solutions.follow_up_done CASCADE'));
afterAll(async () => { await db?.destroy(); });

it('lists only their own unfinished work, urgent first and then oldest', async () => {
  const old = await add({ assignedToId: eve.id, createdAt: new Date('2026-01-01') });
  const newer = await add({ assignedToId: eve.id, status: 'InProgress' });
  const urgent = await add({ assignedToId: eve.id, priority: 'Critical' });
  const raised = await add({ createdById: eve.id, status: 'Reopened' });
  await add({ createdById: eve.id, assignedToId: ravi.id });
  await add({ createdById: eve.id, assignedToName: 'Somebody' });
  for (const status of ['Resolved', 'Closed', 'Lost']) await add({ assignedToId: eve.id, status });
  await add({ assignedToId: eve.id, isDraft: true });
  await db.getRepository(Ticket).softDelete(await add({ assignedToId: eve.id }));
  expect((await work.mine(eve)).items.map((i) => i.id)).toEqual([urgent, old, newer, raised]);
  expect((await work.mine(ravi)).items).toHaveLength(1);
  expect((await work.mine(sam)).items).toHaveLength(0);
});

it('says what is missing before an insurance item can be completed', async () => {
  await add({ ticketType: 'Insurance', assignedToId: eve.id, vehicleRegNo: 'TN01AA0001', newPolicy: { totalPremium: 1000 }, payment: { amount: 1000, collectedAmount: 400, paymentStatus: 'Partial' } });
  expect((await work.mine(eve)).items[0]).toMatchObject({ vehicle: 'TN01AA0001', blocker: expect.stringContaining('₹600 remaining') });
});

it('ticks a follow-up off for that person and that day only', async () => {
  const later = await expiring('TN01AA0002', 20);
  const soon = await expiring('TN 01 AA 0003', 5);
  await expiring('TN01AA0004', 90);
  expect((await work.mine(eve)).followUps.map((f) => [f.id, f.done])).toEqual([[soon, false], [later, false]]);
  await work.setFollowUp(eve, soon, true);
  await work.setFollowUp(eve, soon, true);
  const done = async (u: AuthUser) => (await work.mine(u)).followUps.filter((f) => f.done).map((f) => f.id);
  expect([await done(eve), await done(ravi)]).toEqual([[soon], []]);
  await db.query(`UPDATE solutions.follow_up_done SET day = '2020-01-01'`); // the next day it is back
  expect(await done(eve)).toEqual([]);
  await work.setFollowUp(eve, soon, true);
  await work.setFollowUp(eve, soon, false);
  expect(await done(eve)).toEqual([]);
  await expect(work.setFollowUp(eve, '00000000-0000-4000-8000-0000000000ff', true)).rejects.toThrow('no longer on the follow-up list');
});

it('shows a renewal once: as the work item for whoever has it, and saying who has it for the others', async () => {
  await expiring('TN01AA0005');
  const now = await add({ ticketType: 'Insurance', assignedToId: ravi.id, assignedToName: 'Ravi', vehicleRegNo: 'TN-01-AA-0005' });
  const hers = await work.mine(eve), his = await work.mine(ravi);
  expect(hers.followUps).toMatchObject([{ openId: now, handledBy: 'Ravi' }]);
  expect([his.items.map((i) => i.id), his.followUps]).toEqual([[now], []]);
});

it('adds the renewals of their own leads, and not one of a removed work item', async () => {
  const lead = '00000000-0000-4000-8000-0000000000aa';
  const entry = (refId: string, v: string) => addRenewalToCalendar(db.manager, { refId, ownerId: eve.id, actorId: eve.id, date: inDays(3), title: `Renewal due: ${v} — Kala` });
  await entry(lead, 'TN01AA0006');
  const gone = await expiring('TN01AA0007', 3);
  await entry(gone, 'TN01AA0007');
  await db.getRepository(Ticket).softDelete(gone);
  expect((await work.mine(eve)).followUps).toMatchObject([{ id: lead, vehicle: 'TN01AA0006', customer: 'Kala', openId: null }]);
  expect((await work.mine(ravi)).followUps).toEqual([]);
  expect(await db.getRepository(Meeting).count()).toBe(2);
});

it('gives the resolved work to whoever may close it, saying what is missing', async () => {
  const resolved = (more: Any) => add({ status: 'Resolved', assignedToId: eve.id, assignedToName: 'Eve', ...more });
  const loan = await resolved({ ticketType: 'Loans', resolvedAt: new Date('2026-12-02'), payment: { amount: 0, paymentStatus: 'Pending', collected: true } });
  const car = await resolved({ ticketType: 'Insurance', resolvedAt: new Date('2026-12-01'), newPolicy: { totalPremium: 100 }, payment: { amount: 100, collectedAmount: 100, paymentStatus: 'Paid', collected: true } });
  const general = await resolved({ resolvedAt: new Date('2026-12-03') });
  await resolved({ isDraft: true });
  await add({ status: 'Closed' });
  const all = (await work.mine(sam)).toClose;
  expect(all.map((i) => [i.id, i.assignedTo])).toEqual([[car, 'Eve'], [loan, 'Eve'], [general, 'Eve']]);
  expect(all[0].blocker).toMatch(/^Fill in the New Policy Details before closing: /);
  expect(all[2].blocker).toBeNull();
  expect((await work.mine(person(5, Role.Admin))).toClose.map((i) => i.id)).toEqual([loan, general]); // the Loans team's Admin
  for (const u of [eve, person(4, Role.Agent)]) expect((await work.mine(u)).toClose).toEqual([]);
});

it('gives an Askus Partner only their own customers, without what staff keep to themselves', async () => {
  const raj = person(4, Role.Agent);
  const raised = await add({ ticketType: 'Loans', createdById: raj.id, assignedToId: eve.id, internalNotes: 'his own note' });
  const referred = await add({ ticketType: 'Insurance', referredById: raj.id, createdById: eve.id, assignedToId: eve.id, vehicleRegNo: 'TN01AA0008', internalNotes: 'staff note', newPolicy: { paidByStaff: true, totalPremium: 100 } });
  await add({ assignedToId: eve.id });
  const his = await expiring('TN01AA0009', 9, { referredById: raj.id, referredByName: 'Raj' });
  const notHis = await expiring('TN01AA0010');
  await add({ ticketType: 'Insurance', assignedToId: eve.id, assignedToName: 'Eve', vehicleRegNo: 'TN01AA0009' });
  const w = await work.mine(raj);
  expect(w.canComplete).toBe(false);
  expect(w.items.map((i) => [i.id, i.notes, i.blocker])).toEqual([[raised, 'his own note', null], [referred, null, null]]);
  expect(w.followUps).toMatchObject([{ id: his, openId: his, handledBy: null, partner: null }]);
  await work.setFollowUp(raj, his, true);
  await expect(work.setFollowUp(raj, notHis, true)).rejects.toThrow('no longer');
  expect((await work.mine(eve)).canComplete).toBe(true);
});

it('makes the same table by migration', async () => {
  const q = db.createQueryRunner();
  const cols = () => q.query(`SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'follow_up_done' ORDER BY 1`);
  const wanted = await cols();
  const m = new AddFollowUpDone1800100000000();
  await m.down(q); await m.up(q); await m.up(q);
  expect(await cols()).toEqual(wanted);
  await q.release();
});
