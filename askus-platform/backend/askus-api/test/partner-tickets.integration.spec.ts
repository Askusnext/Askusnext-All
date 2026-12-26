/** What an Askus Partner may create, and what they see of it. Runs on its own Postgres database, dropped and recreated on every run. */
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

const TEST_DB = 'askus_partner_tickets_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const user = { id: '00000000-0000-4000-8000-000000000001', name: 'Sam', roles: [Role.SuperAdmin], permissions: [] } as unknown as AuthUser;

let db: DataSource;
let service: TicketsService;

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let partner: AuthUser;
let other: AuthUser;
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
  const add = async (fullName: string) => {
    const u = await db.getRepository(User).save({ fullName, email: `${fullName}@example.test`, roles: [Role.Agent] } as Any) as Any;
    return { id: u.id, name: fullName, roles: [Role.Agent], permissions: ['tickets'] } as unknown as AuthUser;
  };
  partner = await add('p1'); other = await add('p2');
}, 120_000);

beforeEach(() => db.query('TRUNCATE solutions.tickets CASCADE'));
afterAll(async () => { await db?.destroy(); });

const form = (more: object = {}) => ({ ticketType: 'Insurance', title: 'Bike', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo: 'TN38CL6129', vehicleName: 'Honda Shine', payment: { amount: 5000, paymentStatus: 'Pending' }, ...more });
const row = (id: string) => db.getRepository(Ticket).findOneByOrFail({ id });

it('lets a partner create one in their own name, ignoring everything that is for staff', async () => {
  const { id } = await service.create(form({
    status: 'Resolved', assignedToId: other.id, assignedToName: 'x', referredById: other.id, newPolicy: { referralCommission: 9999 }, cashback: { partnerAmount: 9999 },
    payment: { amount: 5000, paymentStatus: 'Paid', collected: true, collectedAmount: 5000, linkUrl: 'https://example.test' },
  }), partner) as Any;
  expect(await row(id)).toMatchObject({ status: 'Open', assignedToId: null, createdById: partner.id, referredById: partner.id, referredByName: 'p1', newPolicy: null, cashback: null, payment: { amount: 5000, paymentStatus: 'Pending' } });
  expect((await row(id)).payment).not.toHaveProperty('linkUrl');
});

it('refuses office and support work', async () => {
  for (const ticketType of ['General', 'DailyActivity', 'Support', 'Office', undefined]) await expect(service.create(form({ ticketType }), partner)).rejects.toThrow(/Insurance, Loan and Credit Card/);
  await expect(service.create(form({ ticketType: 'General', isDraft: true }), partner)).rejects.toThrow(/Insurance, Loan and Credit Card/);
});

it('lets a partner finish their own draft, then only follow it', async () => {
  const { id } = await service.create(form({ isDraft: true, draftFormData: { a: 1 } }), partner) as Any;
  expect(await service.findOne(id, partner)).toMatchObject({ canEdit: true });
  await expect(service.update(id, form({ isDraft: false }), other)).rejects.toThrow('Not found');
  await expect(service.update(id, form({ isDraft: true, ticketType: 'Support' }), partner)).rejects.toThrow(/Insurance, Loan and Credit Card/);
  // Leaving isDraft out finishes it like any other save, with the same limits.
  await service.update(id, form({ status: 'Resolved', assignedToId: other.id, payment: { amount: 5000, paymentStatus: 'Paid', collected: true } }), partner);
  expect(await row(id)).toMatchObject({ isDraft: false, status: 'Open', assignedToId: null, referredById: partner.id, payment: { paymentStatus: 'Pending' } });
  await expect(service.update(id, { customerName: 'Changed' }, partner)).rejects.toThrow(/Add a comment/);
  await service.addComment(id, 'Please hurry', partner);
  expect(await service.findOne(id, partner)).toMatchObject({ canEdit: false, comments: [{ body: 'Please hurry' }] });
  expect((await service.findAll(partner, {}) as Any).data).toMatchObject([{ id, canEdit: false }]);
  expect((await service.findAll(other, {}) as Any).data).toEqual([]);
  await expect(service.findOne(id, other)).rejects.toThrow('Not found');
});

it('shows the partner the quotes and policy without what Askus earns, and staff everything', async () => {
  const { id } = await service.create(form(), partner) as Any;
  const file = (type: string) => ({ id: type, type, fileName: 'f.pdf', fileUrl: '', storageKey: `k/${type}`, fileSizeBytes: 1, uploadedAt: '' });
  await db.getRepository(Ticket).update(id, {
    quotationComparison: { ccGvw: '1200', rows: [{ insurer: 'Digit', policyAmount: 5000, offer: 100, payable: 4900, commission: 777, margin: 677, odCommissionPct: 15, tds: 7, gridPoints: 'g', partner: 'PB' }] },
    newPolicy: { insurer: 'Digit', policyNumber: 'P1', totalCommission: 777, internalNotes: 'secret', cashbackAmount: 50, referralCommission: 300 },
    premiumIntimation: { totalPayable: 777 }, cashback: { customerAmount: 777 }, documents: ['RC', 'PolicyCopy', 'CommissionProof', 'QuotationComparison'].map(file),
  } as Any);
  const seen = await service.findOne(id, partner) as Any;
  const listed = (await service.findAll(partner, {}) as Any).data[0];
  for (const t of [seen, listed]) {
    expect(JSON.stringify(t)).not.toMatch(/777|677|secret|commissionPct|gridPoints|cashbackAmount/i);
    expect(t.quotationComparison.rows).toEqual([{ insurer: 'Digit', policyAmount: 5000, offer: 100, payable: 4900 }]);
    expect(t.newPolicy).toEqual({ insurer: 'Digit', policyNumber: 'P1', referralCommission: 300 });
    expect(t.documents.map((d: Any) => d.type)).toEqual(['RC', 'PolicyCopy']);
  }
  await expect(service.fileDownloadUrl(id, 'CommissionProof', partner, '')).rejects.toThrow('Document not found');
  await expect(service.addFile(id, { kind: 'PolicyCopy', key: '', fileName: 'f', size: 1 }, partner)).rejects.toThrow(/Only the Askus team/);
  expect(await service.findOne(id, user)).toMatchObject({ canEdit: true, newPolicy: { totalCommission: 777 }, cashback: { customerAmount: 777 } });
});
