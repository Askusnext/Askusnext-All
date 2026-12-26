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

const madeMonthsAgo = (id: string, months: number, days = 0) =>
  db.query(`UPDATE solutions.tickets SET created_at = now() - make_interval(months => $2, days => $3) WHERE id = $1`, [id, months, days]);

it('refuses another within nine months, open or closed, and allows one after that', async () => {
  const { id } = await insurance('TN01AA0002');
  await db.getRepository(Ticket).update(id, { status: 'Closed' });
  await madeMonthsAgo(id, 8, 25);
  await expect(insurance('TN01AA0002')).rejects.toThrow(/last 9 months/);
  await db.getRepository(Ticket).update(id, { status: 'Open' });
  await madeMonthsAgo(id, 9, 1);
  await insurance('TN01AA0002');
  await expect(insurance('TN01AA0002')).rejects.toThrow(ConflictException);
  expect(await active()).toBe(2);
});

it('keeps last year\'s work item editable beside this year\'s, but not moved onto its vehicle', async () => {
  const { id } = await insurance('TN01AA0002');
  const { id: other } = await insurance('TN01AA0009');
  await madeMonthsAgo(id, 10);
  await insurance('TN01AA0002');
  await service.update(id, { vehicleRegNo: 'TN 01 AA 0002', priority: 'Low' }, user);
  await expect(service.update(other, { vehicleRegNo: 'TN01AA0002' }, user)).rejects.toThrow(ConflictException);
});

describe('findVehicleTicket', () => {
  it('finds the open work item for a vehicle, however the number is typed, and nothing for one that has none', async () => {
    const { id, ticketNumber } = await insurance('TN38CL6129') as { id: string; ticketNumber: string };
    expect(await service.findVehicleTicket('tn 38-cl 6129', user)).toMatchObject({ ticketId: id, ticketNumber });
    expect(await service.findVehicleTicket('TN01AA9999', user)).toBeNull();
  });

  it('gives the newest one and says whether it is recent, open or closed', async () => {
    const { id } = await insurance('TN01AA0003');
    await db.getRepository(Ticket).update(id, { status: 'Closed' });
    expect(await service.findVehicleTicket('TN01AA0003', user)).toMatchObject({ ticketId: id, recent: true });
    await madeMonthsAgo(id, 10);
    expect(await service.findVehicleTicket('TN01AA0003', user)).toMatchObject({ ticketId: id, recent: false });
    const { id: next } = await insurance('TN01AA0003');
    expect(await service.findVehicleTicket('TN01AA0003', user)).toMatchObject({ ticketId: next, recent: true });
  });
});

describe('who may see the details of the work item on a vehicle', () => {
  const as = (n: number, role: Role) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, name: `P${n}`, roles: [role], permissions: ['tickets'] }) as unknown as AuthUser;
  const partner = as(7, Role.Agent);
  const make = (by: AuthUser) => service.create({ ticketType: 'Insurance', title: 'Car', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo: 'TN38CL6129', vehicleName: 'Honda City' }, by) as Promise<{ id: string }>;

  it('tells an employee about someone else\'s, with details, and lets them open it', async () => {
    const { id } = await make(as(5, Role.Employee));
    expect(await service.findVehicleTicket('TN38CL6129', as(6, Role.Employee))).toMatchObject({ exists: true, ticketId: id, customerName: 'Mani', vehicleName: 'Honda City', status: 'Open', recent: true, canOpen: true });
    expect(await service.findVehicleTicket('TN38CL6129', as(5, Role.Employee))).toMatchObject({ canOpen: true });
    expect(await service.findVehicleTicket('TN38CL6129', user)).toMatchObject({ canOpen: true });
  });

  it('tells a partner only that there is one, unless they created it', async () => {
    const { id } = await make(as(5, Role.Employee));
    expect(await service.findVehicleTicket('TN38CL6129', partner)).toEqual({ exists: true, recent: true });
    await expect(service.findOne(id, partner)).rejects.toThrow('Not found');
    await madeMonthsAgo(id, 10);
    expect(await service.findVehicleTicket('TN38CL6129', partner)).toBeNull();
    await madeMonthsAgo(id, 1);
    const { ticketNumber } = (await db.getRepository(Ticket).findOneByOrFail({ id }));
    const refusal = await make(partner).catch((e) => e as Error);
    expect(refusal).toBeInstanceOf(ConflictException);
    expect((refusal as Error).message).not.toContain(ticketNumber);
    await db.getRepository(Ticket).update(id, { createdById: partner.id });
    expect(await service.findVehicleTicket('TN38CL6129', partner)).toMatchObject({ ticketId: id, customerName: 'Mani', canOpen: true });
  });
});

describe('the automatic renewal job', () => {
  const policy = { insurer: 'Oriental', expiryDate: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), insuranceStatus: 'Active' };
  const finished = async (reg: string) => {
    const { id } = await insurance(reg, { policy });
    await db.getRepository(Ticket).update(id, { status: 'Closed' });
    await madeMonthsAgo(id, 11);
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
