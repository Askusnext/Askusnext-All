/** The expiry a work item shows and is counted by: the old policy's until the new one's is saved. Runs on its own Postgres database, dropped and recreated on every run. */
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
import { DashboardService } from '../src/solutions/dashboard.service';
import { TicketReportsService } from '../src/solutions/ticket-reports.service';
import { TicketsService } from '../src/solutions/tickets.service';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_policy_expiry_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Sam', roles: [Role.SuperAdmin], permissions: [] } as unknown as AuthUser;

let db: DataSource;
let service: TicketsService;
let reports: TicketReportsService;
let dashboard: DashboardService;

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
  reports = new TicketReportsService(repo(Ticket as never), access, counter);
  dashboard = new DashboardService(repo(Ticket as never), repo(User as never), access, null as never);
}, 120_000);

beforeEach(() => db.query('TRUNCATE solutions.tickets CASCADE'));
afterAll(async () => { await db?.destroy(); });

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function item(vehicleRegNo: string, expiry: number, more: object = {}) {
  const { id } = await service.create({ ticketType: 'Insurance', title: 'Bike', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo, vehicleName: 'Honda Shine' }, user) as Any;
  await db.getRepository(Ticket).update(id, { policy: { insurer: 'Acko', expiryDate: day(expiry), insuranceStatus: 'Active' }, ...more } as Any);
  return id as string;
}
const due = async () => { const r = await reports.upcomingRenewals(user, 30); return [...r.expired, ...r.expiring].map((x) => [x.vehicleRegNo, x.expiryDate]); };
const alerts = async (days = 30) => (await dashboard.getExpiryAlerts(user, days)).map((t: Any) => t.vehicleRegNo);

it('counts by the old expiry until the new one is saved, then by the new one', async () => {
  const a = await item('TN01AA0001', 5);
  await item('TN01AA0002', -3);
  expect(await due()).toEqual([['TN01AA0002', day(-3)], ['TN01AA0001', day(5)]]);
  expect(await alerts()).toEqual(['TN01AA0002', 'TN01AA0001']);

  await service.update(a, { newPolicy: { insurer: 'Digit' } } as Any, user);
  expect(await due()).toHaveLength(2); // saved without an expiry: nothing changes

  await service.update(a, { newPolicy: { insurer: 'Digit', expiryDate: day(370) } } as Any, user);
  expect(await due()).toEqual([['TN01AA0002', day(-3)]]);
  expect(await alerts()).toEqual(['TN01AA0002']);
  expect(await alerts(400)).toEqual(['TN01AA0002', 'TN01AA0001']);
  const kpi = await dashboard.getKPIs(user);
  expect([kpi.expiringIn30Days, kpi.expiredPolicies]).toEqual([0, 1]);
  const { totals } = await reports.counters(user);
  expect([totals.expiring, totals.expired]).toEqual([0, 1]);
  // The previous policy's own date is kept for the quotes and the Previous Insurance tab.
  expect((await db.getRepository(Ticket).findOneByOrFail({ id: a })).policy!.expiryDate).toBe(day(5));
});

it("drops last year's finished item once the renewal has its new expiry, without opening another renewal", async () => {
  await item('TN01AA0003', 5, { status: 'Closed', createdAt: new Date(Date.now() - 300 * 86_400_000) });
  await item('TN01AA0003', 5, { newPolicy: { expiryDate: day(370) } });
  expect(await due()).toEqual([]);
  expect((await reports.generateRenewals()).created).toBe(0);
});

it('moves the date on when it is first saved after the item was resolved', async () => {
  const id = await item('TN01AA0004', 5, { status: 'Resolved' });
  await service.update(id, { newPolicy: { expiryDate: day(370) } } as Any, user);
  expect((await db.getRepository(Ticket).findOneByOrFail({ id })).policy!.expiryDate).toBe(day(370));
});
