/** What a work item accepts: lost customers, two people editing, details that cannot be right, and who owns finished work. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { ActivityLog } from '../src/activity/activity.entities';
import { ActivityService } from '../src/activity/activity.service';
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
import { DashboardService } from '../src/solutions/dashboard.service';
import { EscalationService } from '../src/solutions/escalation.service';
import { Meeting } from '../src/solutions/calendar.entities';
import { TicketReportsService } from '../src/solutions/ticket-reports.service';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_work_item_rules_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Sam', roles: [Role.SuperAdmin], permissions: [] } as unknown as AuthUser;

let db: DataSource;
let service: TicketsService;
let activity: ActivityService;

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
  activity = new ActivityService(repo(ActivityLog as never), repo(User as never), db);
  service = new TicketsService(
    repo(Ticket as never), repo(TicketHistory as never), repo(TicketComment as never), repo(SolutionsCustomer as never), repo(SolutionsVehicle as never),
    repo(User as never), counter, access, activity, { putObject: async () => undefined } as never,
  );
}, 120_000);

afterAll(async () => { await db?.destroy(); });

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const employee = { id: '00000000-0000-4000-8000-000000000002', name: 'Eve', roles: [Role.Employee], permissions: ['tickets'] } as unknown as AuthUser;
const DAY = 86_400_000;
const day = (n: number) => new Date(Date.now() + 5.5 * 3_600_000 + n * DAY).toISOString().slice(0, 10);
const row = (id: string) => db.getRepository(Ticket).findOneByOrFail({ id }) as Any;
const make = async (reg: string, more: Any = {}, who = employee) => ((await service.create({ ticketType: 'Insurance', title: 'B', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo: reg, vehicleName: 'Shine',
  policy: { insurer: 'Digit', startDate: day(-360), expiryDate: day(5), insuranceStatus: 'Active' }, ...more }, who)) as Any).id as string;
const policy = { insurer: 'Digit', startDate: day(6), expiryDate: day(370), totalPremium: 1000, totalCommission: 500 };
const settle = async (id: string) => { await service.addReceipt(id, { amount: 1000 }, employee); await service.updatePayment(id, { collected: true }, employee); };

describe('a customer who did not go ahead', () => {
  it('is marked Lost with a reason, without a payment, and is left out of what is open and due', async () => {
    const id = await make('TN02AA0001', { payment: { amount: 5000, paymentStatus: 'Pending' } });
    await expect(service.updateStatus(id, 'Lost', '', employee)).rejects.toThrow('Add a comment');
    await db.getRepository(Meeting).save({ userId: user.id, title: 'Renewal due: TN02AA0001 — Mani', startTime: new Date(), endTime: new Date(), source: 'manual', visibilityScope: 'team', externalId: 'renewal:last-year', createdBy: user.id } as Any);
    const reports = new TicketReportsService(db.getRepository(Ticket), new TicketAccessService(null as never), null as never);
    const due = async () => (await reports.upcomingRenewals(user, 30)).expiring.filter((r) => r.vehicleRegNo === 'TN02AA0001').length;
    expect(await due()).toBe(1);
    await service.updateStatus(id, 'Lost', 'Price too high', employee);
    expect(await due()).toBe(0);
    expect(await row(id)).toMatchObject({ status: 'Lost' });
    expect((await row(id)).closedAt).toBeInstanceOf(Date);
    expect(await db.getRepository(Meeting).countBy({ externalId: 'renewal:last-year' })).toBe(0);
    await expect(service.update(id, { customerName: 'X' }, user)).rejects.toThrow('marked Lost');
    const dash = new DashboardService(db.getRepository(Ticket), db.getRepository(User), new TicketAccessService(null as never), { staffScope: async () => ({ all: true, ids: [] }) } as never);
    expect((await dash.getCollections(user)).pending).toBe(0);
    // The customer came back: whoever works on it may reopen it.
    await expect(service.updateStatus(id, 'Resolved', 'x', employee)).rejects.toThrow('marked Lost');
    await service.updateStatus(id, 'Reopened', 'Customer called back', employee);
    expect(await row(id)).toMatchObject({ status: 'Reopened', closedAt: null });
  });

  it('is refused once money came in or the policy is bought', async () => {
    const id = await make('TN02AA0002');
    await service.update(id, { newPolicy: policy }, employee);
    await service.addReceipt(id, { amount: 400 }, employee);
    await expect(service.updateStatus(id, 'Lost', 'x', employee)).rejects.toThrow('₹400 has been received');
    await service.cancelReceipt(id, (await row(id)).payment.receipts[0].id, 'Returned', employee);
    await service.update(id, { newPolicy: { ...policy, policyNumber: 'BOUGHT1' } }, employee);
    await expect(service.updateStatus(id, 'Lost', 'x', employee)).rejects.toThrow('already been bought');
    await expect(make('TN02AA0003', { status: 'Lost' })).rejects.toThrow('mark it Lost');
  });
});

describe('two people with the same work item open', () => {
  it('keeps what each of them filled in, and names a detail both changed', async () => {
    const id = await make('TN02BB0001');
    await service.update(id, { newPolicy: policy }, employee);
    const was = { newPolicy: (await row(id)).newPolicy, referredById: null };
    const mine = { ...policy, hasCashback: false, isReferral: false };
    const seen = { newPolicy: { ...mine, coverType: 'Third Party' } };
    await service.update(id, { newPolicy: { ...policy, policyNumber: 'AB1', coverType: 'Comprehensive' } }, user);
    // Eve opened it before that: the number stays, and the cover her form only suggested does not replace the saved one.
    await service.update(id, { newPolicy: { ...mine, coverType: 'Third Party', ncbPercent: 20 }, was, seen }, employee);
    expect((await row(id)).newPolicy).toMatchObject({ policyNumber: 'AB1', coverType: 'Comprehensive', ncbPercent: 20 });
    const both = { newPolicy: { ...mine, policyNumber: 'ZZ9', ncbPercent: 20 }, was, seen };
    const refused = await service.update(id, both, employee).catch((e) => e.getResponse());
    expect(refused).toMatchObject({ code: 'EDIT_CONFLICT', message: 'Sam also changed policy number (now AB1) while you had this work item open.' });
    await service.update(id, { ...both, overwrite: true }, employee);
    expect((await row(id)).newPolicy).toMatchObject({ policyNumber: 'ZZ9', coverType: 'Comprehensive' });
  });

  it('does the same for the work item itself, its status and its quotations', async () => {
    const id = await make('TN02BB0002');
    const { status, customerMobile, internalNotes } = await row(id);
    const was = { status, customerMobile, internalNotes, referredById: null };
    await service.update(id, { customerMobile: '9111111111' }, user);
    await service.updateStatus(id, 'InProgress', 'started', user);
    await service.update(id, { status, customerMobile, internalNotes: 'Call after 5', was }, employee);
    expect(await row(id)).toMatchObject({ status: 'InProgress', customerMobile: '9111111111', internalNotes: 'Call after 5' });
    await expect(service.update(id, { customerMobile: '9222222222', was }, employee)).rejects.toThrow('customer mobile (now 9111111111)');

    const quotes = (insurer: string) => ({ ccGvw: '110', rows: [{ insurer, policyAmount: 1000 }] }) as Any;
    await service.saveQuotationComparison(id, quotes('Digit'), user);
    await expect(service.saveQuotationComparison(id, { ...quotes('Acko'), was: {} }, employee)).rejects.toThrow('the quotations (now Digit)');
    await service.saveQuotationComparison(id, { ...quotes('Acko'), was: (await row(id)).quotationComparison }, employee);
    expect((await row(id)).quotationComparison).toMatchObject({ rows: [{ insurer: 'Acko' }] });
    expect((await row(id)).quotationComparison).not.toHaveProperty('was');
  });

  it('follows a referral added meanwhile instead of taking it away', async () => {
    const partner = await db.getRepository(User).save({ fullName: 'Ref', email: 'r1@example.test', roles: [Role.Agent] } as never) as unknown as { id: string };
    const id = await make('TN02BB0003');
    await service.update(id, { referredById: partner.id }, user);
    const form = { ...policy, isReferral: false };
    await service.update(id, { newPolicy: form, was: { newPolicy: null, referredById: null }, seen: { newPolicy: form } }, employee);
    expect(await row(id)).toMatchObject({ referredById: partner.id, newPolicy: { isReferral: true, referralPartnerId: partner.id } });
  });

  it('never loses a file or a save made at the same moment', async () => {
    const id = await make('TN02BB0004');
    const add = (n: number) => service.addFile(id, { kind: 'Other', key: `ticket-docs/${id}/00000000-0000-4000-8000-00000000000${n}.pdf`, fileName: `${n}.pdf`, size: 1 }, employee);
    await Promise.all([1, 2, 3, 4].map(add));
    expect((await row(id)).documents).toHaveLength(4);
    const results = await Promise.allSettled([service.update(id, { internalNotes: 'a' }, employee), service.update(id, { customerMobile: '9333333333' }, user)]);
    const t = await row(id);
    for (const [i, saved] of [t.internalNotes === 'a', t.customerMobile === '9333333333'].entries()) expect(saved).toBe(results[i].status === 'fulfilled');
  });
});

describe('policy details and finished work', () => {
  it('refuses details that cannot be right and a number used for another vehicle', async () => {
    const id = await make('TN02CC0001');
    const save = (more: object) => service.update(id, { newPolicy: { ...policy, ...more } }, employee);
    await expect(save({ netPremium: 1000, gst: 180, totalPremium: 5000 })).rejects.toThrow('not ₹5,000');
    await expect(save({ startDate: day(3) })).rejects.toThrow('the old one runs until');
    await save({ startDate: day(3), overlapOk: true });
    await save({ policyNumber: 'NIA/12-34' });
    const other = await make('TN02CC0002');
    await expect(service.update(other, { newPolicy: { ...policy, policyNumber: 'nia 1234' } }, employee)).rejects.toThrow(/already on TKT-\d+, for TN02CC0001/);
  });

  it('keeps the old expiry, gives it an owner and locks whose policy it is; reopening puts the old expiry back', async () => {
    const id = await make('TN02CC0003');
    await service.update(id, { newPolicy: policy }, employee);
    await settle(id);
    await expect(service.updateStatus(id, 'Resolved', 'done', user)).rejects.toThrow('Nobody is assigned');
    await service.updateStatus(id, 'Resolved', 'done', employee);
    expect(await row(id)).toMatchObject({ assignedToId: employee.id, assignedToName: 'Eve', policy: { expiryDate: policy.expiryDate, previousExpiryDate: day(5) } });
    expect(await db.getRepository(Meeting).findOneBy({ externalId: `renewal:${id}` })).toMatchObject({ userId: employee.id });
    for (const [change, what] of [[{ vehicleRegNo: 'TN99ZZ9999' }, 'vehicle number'], [{ customerName: 'Other' }, 'customer name'], [{ policy: { ...(await row(id)).policy, expiryDate: day(5) } }, 'policy expiry']] as const) {
      await expect(service.update(id, change, user)).rejects.toThrow(`Reopen it to change: ${what}`);
    }
    await service.update(id, { customerMobile: '9444444444', vehicleRegNo: 'TN02CC0003', customerName: 'Mani' }, employee);
    await service.updateStatus(id, 'Reopened', 'wrong', employee);
    expect((await row(id)).policy).toMatchObject({ expiryDate: day(5) });
    expect((await row(id)).policy).not.toHaveProperty('previousExpiryDate');
  });

  it('reads the old expiry of work finished earlier from its history', async () => {
    const id = await make('TN02CC0004', { status: 'Open' });
    const was = (await row(id)).policy;
    const now = { ...was, expiryDate: day(370) };
    await db.getRepository(Ticket).update(id, { status: 'Resolved', policy: now } as Any);
    await db.getRepository(TicketHistory).save({ ticketId: id, changedById: null, changedByName: 'x', fieldChanged: 'policy', oldValue: JSON.stringify(was), newValue: JSON.stringify(now) } as Any);
    expect((await service.findOne(id, user) as Any).policy.previousExpiryDate).toBe(day(5));
  });
});

it('escalates to the Admin above and the Super Admin, and says who could not be told', async () => {
  const users = db.getRepository(User);
  const add = async (fullName: string, role: Role, more: Any = {}) => (await users.save({ fullName, email: `${fullName}@example.test`, roles: [role], isActive: true, ...more } as Any)) as Any;
  const boss = await add('Boss', Role.Admin);
  const owner = await add('Owner', Role.SuperAdmin);
  const eve = await add('Evelyn', Role.Employee, { reportingAdminId: boss.id });
  const actor = { ...employee, id: eve.id, name: 'Evelyn' } as AuthUser;
  const id = await make('TN02DD0001', {}, actor);
  const told: string[] = [];
  let works = true;
  const escalation = new EscalationService(users, service, { tellStaff: async (to: Any, _s: string, text: string) => { told.push(`${to.email}: ${text.split('\n')[0]}`); return works; } } as never);
  expect(await escalation.escalate(id, 'Customer is angry', actor)).toEqual({ told: ['Boss', 'Owner'], missed: [] });
  expect(told[0]).toMatch(/^Boss@example.test: Evelyn escalated TKT-\d+: Customer is angry$/);
  expect(await row(id)).toMatchObject({ priority: 'Critical' });
  expect(((await service.findOne(id, user)) as Any).comments.at(-1).body).toBe('Escalated: Customer is angry');
  works = false;
  await users.update(eve.id, { reportingAdminId: null } as Any);
  expect(await escalation.escalate(id, 'Again', actor)).toEqual({ told: [], missed: ['Owner'] });
  expect(owner.id).toBeTruthy();
});

describe('closed work in the work item list', () => {
  it('leaves the list, and comes back when its vehicle number is searched, however it is typed', async () => {
    const [open, closed, daily] = [await make('TN77ZZ0001'), await make('TN77ZZ0002'), await make('TN77ZZ0003')];
    await db.getRepository(Ticket).update({ id: closed }, { status: 'Closed', closedAt: new Date() });
    await db.getRepository(Ticket).update({ id: daily }, { status: 'Closed', closedAt: new Date(), ticketType: 'DailyActivity' });
    const list = async (q: Any = {}, who = employee) => (await service.findAll(who, { hideClosed: 'true', pageSize: '100', ...q })).data.map((t: Any) => t.id);
    const plain = await list();
    expect(plain).toContain(open);
    expect(plain).toContain(daily); // completed daily activities keep their own weekly rule
    expect(plain).not.toContain(closed);
    expect(await list({}, user)).not.toContain(closed);
    for (const search of ['TN77ZZ0002', 'tn 77 zz 0002', 'TN-77-ZZ-0002', '0002']) expect(await list({ search })).toContain(closed);
    expect(await list({ search: 'TN 77 ZZ 0002' })).not.toContain(open);
    expect(await list({ status: 'Closed' })).toContain(closed);
    expect(await list({ search: 'nobody by this name' })).toEqual([]); // no digits: not taken for a vehicle number
    expect(await list({ hideClosed: undefined })).toContain(closed); // the board still shows them
  });
});
