/** The Super Admin's company figures. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { AccessGuard, AuthUser } from '../src/common/access';
import { Reflector } from '@nestjs/core';
import { ensureSchemas } from '../src/common/ensure-schemas';
import { Role } from '../src/common/roles';
import { SnakeNamingStrategy } from '../src/common/snake-naming.strategy';
import { User } from '../src/identity/identity.entities';
import { AddCompanyExpenses1799900000000 } from '../src/migrations/1799900000000-AddCompanyExpenses';
import { PettyCashEntry } from '../src/petty-cash/petty-cash.entities';
import { CompanyExpense } from '../src/solutions/company-expense.entities';
import { CompanyPerformanceController } from '../src/solutions/company-performance.controller';
import { CompanyPerformanceService } from '../src/solutions/company-performance.service';
import { DashboardService } from '../src/solutions/dashboard.service';
import { ProductOrder } from '../src/solutions/product-order.entity';
import { Ticket } from '../src/solutions/solutions.entities';
import { TicketAccessService } from '../src/solutions/ticket-access.service';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_company_performance_test';
const at = (name: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${name}`; return u.toString(); };
const boss = { id: '00000000-0000-4000-8000-000000000001', name: 'Boss', roles: [Role.SuperAdmin], permissions: [] } as unknown as AuthUser;
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: DataSource;
let service: CompanyPerformanceService;
let ravi: string;
let partner: string;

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
  // The table as production gets it: from the migration, not from the entity.
  const q = db.createQueryRunner();
  await q.query('DROP TABLE solutions.company_expenses');
  await new AddCompanyExpenses1799900000000().up(q);
  await q.release();
  const dashboard = new DashboardService(db.getRepository(Ticket), db.getRepository(User), new TicketAccessService(null as never), { staffScope: async () => ({ all: true, ids: [] }) } as never);
  service = new CompanyPerformanceService(db.getRepository(Ticket), db.getRepository(CompanyExpense), dashboard);
  const add = async (fullName: string, role: Role) => (await db.getRepository(User).save({ fullName, email: `${fullName}@example.test`, roles: [role] } as Any) as Any).id as string;
  ravi = await add('Ravi', Role.Employee); partner = await add('Kumar', Role.Agent);
}, 120_000);
afterAll(async () => { await db?.destroy(); });

let n = 0;
const ticket = (more: object) => db.getRepository(Ticket).save({
  ticketNumber: `T-${++n}`, title: 'x', ticketType: 'Insurance', status: 'Closed', customerName: 'Mani', customerMobile: '9000000001', closedAt: new Date('2026-12-10T06:00:00Z'), createdById: boss.id, assignedToId: ravi, ...more,
} as Any);

it('adds up the month: income, what was given away, what was spent and what is left', async () => {
  await ticket({ referredById: partner, referredByName: 'Kumar', newPolicy: { totalPremium: 10000, totalCommission: 1000, hasCashback: true, cashbackAmount: 300, isReferral: true, referralPartnerId: partner, referralCommission: 300 },
    cashback: { customerAmount: 300, partnerAmount: 300 } });
  await ticket({ newPolicy: { totalPremium: 5000 } });
  await ticket({ ticketType: 'CCSwipe', assignedToId: null, creditCardTicketData: { amount: 20000, chargeAmount: 400 }, cashback: { customerAmount: 50, partnerAmount: 0 } });
  // 1 December in India, still November in UTC; and the last moment of November.
  await ticket({ closedAt: new Date('2026-11-30T18:30:00Z'), newPolicy: { totalPremium: 1000, totalCommission: 100 } });
  await ticket({ closedAt: new Date('2026-11-30T18:29:59Z'), newPolicy: { totalPremium: 7000, totalCommission: 70 } });
  await ticket({ status: 'Resolved', newPolicy: { totalPremium: 99999, totalCommission: 9999 } });
  await ticket({ isDraft: true, newPolicy: { totalPremium: 99999, totalCommission: 9999 } });
  await service.add(boss, { kind: 'OUT', entryDate: '2026-12-01', category: 'Office rent', amount: 250.5, party: ' Owner ' });
  await service.add(boss, { kind: 'OUT', entryDate: '2026-12-31', category: 'Employee salary', amount: 400 });
  await service.add(boss, { kind: 'OUT', entryDate: '2027-01-01', category: 'Employee salary', amount: 9000 });
  await service.add(boss, { kind: 'IN', entryDate: '2026-12-05', category: 'Loan commission', amount: 500 });
  await db.getRepository(PettyCashEntry).save([['OUT', 49.5], ['IN', 5000]].map(([type, amount]) => ({ entryDate: '2026-12-02', type, amount, category: 'Tea', createdById: boss.id, createdByName: 'Boss' })) as Any);
  await db.getRepository(ProductOrder).save({ txnId: 'x1', planId: 'p', planName: 'p', baseAmount: 1000, gstAmount: 180, amount: 1180, name: 'a', mobile: '9', email: 'e', status: 'Paid', paidAt: new Date('2026-12-03T00:00:00Z') } as Any);

  const r = await service.report(boss, '2026-12');
  expect(r).toMatchObject({
    month: '2026-12', closed: 4, turnover: 37180, workIncome: 1500, productSales: 1000, otherIncome: 500, income: 3000, cashback: 350, referral: 300, expenses: 700, spent: 1350, net: 1650,
    expenseGroups: [{ category: 'Employee salary', amount: 400 }, { category: 'Office rent', amount: 250.5 }, { category: 'Petty cash', amount: 49.5 }],
    types: [{ type: 'Insurance', count: 3, turnover: 16000, income: 1100 }, { type: 'Credit card', count: 1, turnover: 20000, income: 400 }],
    employees: [{ name: 'Ravi', count: 3, income: 1100, net: 500 }, { id: boss.id, name: 'Unknown', count: 1, net: 350 }],
    partners: [{ id: partner, name: 'Kumar', count: 1, turnover: 10000, referral: 300 }],
    noCommission: [{ turnover: 5000 }],
  });
  expect(r.entries.map((e) => [e.category, e.amount, e.party])).toEqual([['Employee salary', 400, null], ['Loan commission', 500, null], ['Office rent', 250.5, 'Owner']]);
  expect(r.trend.map((t) => [t.month, t.net])).toEqual([['2026-07', 0], ['2026-08', 0], ['2026-09', 0], ['2026-10', 0], ['2026-11', 70], ['2026-12', 1650]]);
  await expect(service.report(boss, '2026-13')).rejects.toThrow('Choose a month');
});

it('changes and deletes an entry, and refuses a wrong date or category', async () => {
  const e = await service.add(boss, { kind: 'OUT', entryDate: '2026-02-01', category: 'Advertisement', amount: 10 });
  await service.change(boss, e.id, { kind: 'OUT', entryDate: '2026-02-02', category: 'Equipment', amount: 20 });
  expect((await service.report(boss, '2026-02')).entries).toMatchObject([{ category: 'Equipment', amount: 20, updatedByName: 'Boss' }]);
  await service.remove(e.id);
  await expect(service.remove(e.id)).rejects.toThrow('Entry not found');
  expect(() => service.add(boss, { kind: 'OUT', entryDate: '2026-02-30', category: 'Equipment', amount: 1 })).toThrow('valid date');
  expect(() => service.add(boss, { kind: 'IN', entryDate: '2026-02-01', category: 'Equipment', amount: 1 })).toThrow('category');
});

it('is for the Super Admin alone', () => {
  const may = (role: Role) => new AccessGuard(new Reflector()).canActivate({
    switchToHttp: () => ({ getRequest: () => ({ user: { roles: [role], permissions: ['reports', 'payments'] } }) }), getHandler: () => CompanyPerformanceController.prototype.report, getClass: () => CompanyPerformanceController,
  } as Any);
  expect(may(Role.SuperAdmin)).toBe(true);
  for (const role of [Role.Admin, Role.Employee, Role.Agent]) expect(() => may(role)).toThrow('Forbidden');
});

it('tells an Admin what each of their people did in the month, without what Askus earns', async () => {
  await db.query('TRUNCATE solutions.tickets CASCADE');
  const add = async (fullName: string, role: Role, more: object = {}) => (await db.getRepository(User).save({ fullName, email: `${fullName}@example.test`, roles: [role], createdAt: new Date('2026-11-05T00:00:00Z'), ...more } as Any) as Any).id as string;
  const target = await add('Target', Role.Agent, { partnerCategory: 'EXPERIENCED', experienceYears: 1 });
  const free = await add('Free', Role.Agent, { partnerCategory: 'FREELANCER' });
  const outside = await add('Outside', Role.Employee);
  const lead = { id: await add('Lead', Role.Admin), name: 'Lead', roles: [Role.Admin], permissions: [] } as unknown as AuthUser;
  const team = { staffScope: async (u: AuthUser) => (u.id === boss.id ? { all: true, ids: [] } : { all: false, ids: [lead.id, ravi, target, free] }) };
  const dashboard = new DashboardService(db.getRepository(Ticket), db.getRepository(User), new TicketAccessService(null as never), team as never);
  await ticket({ referredById: target, newPolicy: { totalPremium: 200000, netPremium: 175000, totalCommission: 8888 } });
  await ticket({ createdById: free, assignedToId: null, referredById: free, newPolicy: { totalPremium: 5000, netPremium: 4000, totalCommission: 8888, referralCommission: 100 } });
  await ticket({ status: 'Open', closedAt: null, referredById: target });
  await ticket({ assignedToId: outside, newPolicy: { totalPremium: 10 } });
  await ticket({ closedAt: new Date('2026-11-01T00:00:00Z'), newPolicy: { totalPremium: 10 } });

  const r = await dashboard.getStaffPerformance(lead, '2026-12');
  expect(Object.fromEntries(r.people.map((p) => [p.name, [p.group, p.closed, p.open, p.business, p.earned, p.targets?.percent ?? null]]))).toEqual({
    Ravi: ['Employee', 1, 1, 200000, 0, null],
    // Half of the Motor target, nothing yet on the three loan products.
    Target: ['Partner', 1, 1, 200000, 12500, 13],
    Free: ['Freelancer', 1, 0, 5000, 100, null],
  });
  expect(JSON.stringify(r)).not.toContain('8888');
  expect((await dashboard.getStaffPerformance(boss, '2026-12')).people.map((p) => p.name)).toContain('Outside');
  expect((await dashboard.getStaffPerformance(lead, '2026-11')).people.find((p) => p.name === 'Ravi')).toMatchObject({ closed: 1, business: 10 });

  // Over a year the targets and basic pay are counted for each month since the partner joined (November), not before.
  const year = await dashboard.getStaffPerformance(lead, '2026-01-01_2026-12-27');
  expect(year.people.find((p) => p.name === 'Target')).toMatchObject({ closed: 1, earned: 25000, targets: { months: 2, percent: 6 } });
  expect(year.people.find((p) => p.name === 'Ravi')).toMatchObject({ closed: 2, business: 200010 });
  expect(year.people.find((p) => p.name === 'Free')).toMatchObject({ earned: 100 });
  expect((await dashboard.getStaffPerformance(lead, '2026-10')).people.find((p) => p.name === 'Target')).toMatchObject({ earned: 0, targets: null });
});

it('reports any dates, and its months add up to the total', async () => {
  await db.query('TRUNCATE solutions.tickets, solutions.company_expenses CASCADE');
  const on = (day: string, premium: number) => ticket({ closedAt: new Date(`${day}T06:00:00Z`), newPolicy: { totalPremium: premium, totalCommission: premium / 10 } });
  await on('2026-02-09', 1000); await on('2026-02-10', 2000); await on('2026-03-20', 4000); await on('2026-03-21', 8000);
  await service.add(boss, { kind: 'OUT', entryDate: '2026-02-09', category: 'Equipment', amount: 5 });
  await service.add(boss, { kind: 'OUT', entryDate: '2026-02-11', category: 'Equipment', amount: 50 });
  const r = await service.report(boss, '2026-02-10_2026-03-20');
  expect(r).toMatchObject({ closed: 2, turnover: 6000, income: r.trend[0].income + r.trend[1].income, expenses: 50 });
  expect(r.trend.map((t) => [t.month, t.turnover])).toEqual([['2026-02', 2000], ['2026-03', 4000]]);
  expect(r.entries).toHaveLength(1);
});
