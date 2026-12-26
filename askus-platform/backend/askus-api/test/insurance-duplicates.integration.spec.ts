/** One vehicle, one open insurance work item. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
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
import { TicketReportsService } from '../src/solutions/ticket-reports.service';
import { TicketComment, TicketHistory } from '../src/solutions/ticketing.entities';
import { TicketsService } from '../src/solutions/tickets.service';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_insurance_dup_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Sam', roles: [Role.SuperAdmin], permissions: [] } as unknown as AuthUser;

let db: DataSource;
let service: TicketsService;
let reports: TicketReportsService;

const insurance = (vehicleRegNo: string, more: object = {}) =>
  service.create({ ticketType: 'Insurance', title: 'Bike', customerName: 'C', customerMobile: '9000000001', vehicleRegNo, vehicleName: 'Honda Shine', ...more }, user) as Promise<{ id: string }>;
const active = () => db.getRepository(Ticket).count({ where: { ticketType: 'Insurance' } });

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
    repo(User as never), counter, access, { log: async () => undefined, logAmounts: async () => undefined } as never, {} as never,
  );
  reports = new TicketReportsService(repo(Ticket as never), access, counter);
}, 120_000);

beforeEach(() => db.query('TRUNCATE solutions.tickets CASCADE'));
afterAll(async () => { await db?.destroy(); });

it('refuses a second one for the same vehicle, however the number is typed', async () => {
  await insurance('TN38CL6129');
  await expect(insurance('tn 38-cl 6129')).rejects.toThrow(ConflictException);
  await insurance('TN38CL6130');
  expect(await active()).toBe(2);
});

it('lets only one through when the same vehicle is saved several times at once', async () => {
  await insurance('TN01AA0001'); // the customer and vehicle records exist, so nothing but the duplicate check can refuse
  await db.query('TRUNCATE solutions.tickets CASCADE');
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => insurance('TN01AA0001')));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ConflictException);
  expect(await active()).toBe(1);
});

it('allows a new one once the earlier one is closed', async () => {
  const { id } = await insurance('TN01AA0002');
  await db.getRepository(Ticket).update(id, { status: 'Closed' });
  await insurance('TN01AA0002');
  expect(await active()).toBe(2);
});

describe('findVehicleTicket', () => {
  it('finds the open work item for a vehicle, however the number is typed, and nothing for one that has none', async () => {
    const { id, ticketNumber } = await insurance('TN38CL6129') as { id: string; ticketNumber: string };
    expect(await service.findVehicleTicket('tn 38-cl 6129')).toEqual({ ticketId: id, ticketNumber });
    expect(await service.findVehicleTicket('TN01AA9999')).toBeNull();
  });

  it('ignores a closed work item, so the vehicle is free again', async () => {
    const { id } = await insurance('TN01AA0003');
    await db.getRepository(Ticket).update(id, { status: 'Closed' });
    expect(await service.findVehicleTicket('TN01AA0003')).toBeNull();
  });
});

describe('the automatic renewal job', () => {
  const policy = { insurer: 'Oriental', expiryDate: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), insuranceStatus: 'Active' };
  const finished = async (reg: string) => {
    const { id } = await insurance(reg, { policy });
    await db.getRepository(Ticket).update(id, { status: 'Closed' });
  };

  it('opens one renewal, and only once', async () => {
    await finished('TN01AA0003');
    expect((await reports.generateRenewals()).created).toBe(1);
    expect((await reports.generateRenewals()).created).toBe(0);
  });

  it('leaves a vehicle alone when staff already have an open work item for it', async () => {
    await finished('TN01AA0004');
    await insurance('TN 01 AA 0004');
    expect((await reports.generateRenewals()).created).toBe(0);
    expect(await active()).toBe(2);
  });
});
