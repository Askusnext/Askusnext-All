/** Endorsements, claims and support items find their insurance work item by vehicle number. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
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

const TEST_DB = 'askus_policy_links_test';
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

beforeEach(() => db.query('TRUNCATE solutions.tickets CASCADE'));
afterAll(async () => { await db?.destroy(); });

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const employee = { id: '00000000-0000-4000-8000-000000000002', name: 'Eve', roles: [Role.Employee], permissions: ['tickets'] } as unknown as AuthUser;
const REG = 'TN38CL6129';

/** An insurance work item, optionally with the policy that was issued on it (days from today). */
async function policy(vehicleRegNo: string, term?: [number, number], status = term ? 'Closed' : 'Open') {
  const { id } = await service.create({ ticketType: 'Insurance', title: 'Bike', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo, vehicleName: 'Honda Shine' }, user) as Any;
  await db.getRepository(Ticket).update(id, { status, ...(term && { createdAt: new Date(Date.now() - Math.max(300, -term[0]) * 86_400_000), newPolicy: { insurer: 'Acko', policyNumber: `P${term[0]}`, startDate: day(term[0]), expiryDate: day(term[1]) } }) } as Any);
  return id as string;
}
const support = (category: string, vehicleRegNo?: string, more: object = {}, by = user) =>
  service.create({ ticketType: 'Support', title: category, vehicleRegNo, supportTicketData: { issueCategory: category, issueSummary: 'Name change' }, ...more }, by) as Promise<Any>;
const read = (id: string, by = user) => service.findOne(id, by) as Promise<Any>;

it('links to the policy in force from the vehicle number alone, however it is typed, not to the renewal being worked on', async () => {
  await policy(REG, [-500, -136]);
  const current = await policy(REG, [-100, 264]);
  const renewal = await policy(REG);
  const e = await support('Endorsement', 'tn 38-cl 6129');
  expect(e).toMatchObject({ linkedTicketId: current, vehicleRegNo: REG, vehicleName: 'Honda Shine', customerName: 'Mani', customerMobile: '9000000001', customerId: null });
  expect((await read(e.id)).linkedPolicy).toMatchObject({ ticketId: current, state: 'active', insurer: 'Acko', policyNumber: 'P-100', canOpen: true });
  expect((await service.policyLookup(REG, user)).map((p) => p.state)).toEqual(['active', 'expired', 'pending']);
  // Seen from every work item of the vehicle; the other ones say which policy it is on.
  expect((await read(current)).linkedRequests).toMatchObject([{ id: e.id, category: 'Endorsement', summary: 'Name change', otherPolicy: null }]);
  expect((await read(renewal)).linkedRequests).toMatchObject([{ id: e.id, otherPolicy: (await read(current)).ticketNumber }]);
});

it('takes another policy of the same vehicle when chosen, never one of another vehicle', async () => {
  const old = await policy(REG, [-500, -136]);
  await policy(REG, [-100, 264]);
  const other = await policy('TN01AA0001', [-10, 354]);
  expect((await support('Claim', REG, { linkedTicketId: old })).linkedTicketId).toBe(old);
  await expect(support('Claim', REG, { linkedTicketId: other })).rejects.toThrow('not for this vehicle');
});

it('refuses an endorsement or claim without a vehicle we insured; other support work does not need one', async () => {
  await expect(support('Endorsement')).rejects.toThrow('Enter the vehicle number');
  await expect(support('Claim', 'TN99ZZ9999')).rejects.toThrow('No insurance work item found');
  expect(await support('Technical')).toMatchObject({ linkedTicketId: null, vehicleRegNo: null });
  expect(await support('PolicySupport', 'tn99zz9999')).toMatchObject({ linkedTicketId: null, vehicleRegNo: 'TN99ZZ9999' });
});

it('keeps the link on later edits, moves it when the vehicle is corrected, and records that', async () => {
  const first = await policy(REG, [-400, -36]);
  const e = await support('Claim', REG);
  await policy(REG, [-35, 330]);
  await service.update(e.id, { internalNotes: 'called', vehicleRegNo: REG, supportTicketData: { issueCategory: 'Claim', issueSummary: 'Dent' } }, user);
  expect((await read(e.id)).linkedTicketId).toBe(first);
  const other = await policy('TN01AA0001', [-10, 354]);
  await service.update(e.id, { vehicleRegNo: 'TN01AA0001' }, user);
  const moved = await read(e.id);
  expect(moved).toMatchObject({ linkedTicketId: other, vehicleRegNo: 'TN01AA0001' });
  expect(moved.history.some((h: Any) => h.fieldChanged === 'insurance work item' && h.oldValue === moved.history.find((x: Any) => x.fieldChanged === 'insurance work item').oldValue && h.newValue === moved.linkedPolicy.ticketNumber)).toBe(true);
  expect((await read(first)).linkedRequests).toEqual([]);
});

it('links a draft when it is finished', async () => {
  const p = await policy(REG, [-10, 354]);
  const draft = await service.create({ isDraft: true, ticketType: 'Support', draftFormData: {} }, user) as Any;
  await service.update(draft.id, { isDraft: false, ticketType: 'Support', vehicleRegNo: REG, supportTicketData: { issueCategory: 'Endorsement', issueSummary: 'x' } }, user);
  expect(await read(draft.id)).toMatchObject({ isDraft: false, linkedTicketId: p, customerName: 'Mani' });
});

it('lets an employee open the policy to read it, not to change it, and keeps it from a partner', async () => {
  const p = await policy(REG, [-10, 354]);
  const mine = await support('Claim', REG, {}, employee);
  expect((await read(mine.id, employee)).linkedPolicy).toMatchObject({ ticketId: p, canOpen: true });
  expect(await read(p, employee)).toMatchObject({ canEdit: false });
  await expect(service.update(p, { priority: 'Low' }, employee)).rejects.toThrow('view it but not change it');
  await expect(read(p, { ...employee, roles: [Role.Agent] } as never)).rejects.toThrow('Not found');
});
