/** Every amount entered, changed, removed or sent is on record. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { ActivityLog } from '../src/activity/activity.entities';
import { ActivityService } from '../src/activity/activity.service';
import ExcelJS from 'exceljs';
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
import { staffWorkRecords, staffWorkXlsx } from '../src/solutions/staff-work-export';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_amount_history_test';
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
const said = async (id: string) => ((await service.findOne(id, user)) as Any).activityLog.filter((e: Any) => e.amount).map((e: Any) => `${e.performedByName} ${e.action}`);

it('keeps who changed the cashback, the discount and the payment, from what, to what', async () => {
  const { id } = await service.create({ ticketType: 'Insurance', title: 'Bike', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo: 'TN38CL6129', vehicleName: 'Honda Shine' }, employee) as Any;
  expect(await said(id)).toEqual([]);
  await service.update(id, { newPolicy: { insurer: 'Digit', hasCashback: true, cashbackAmount: 500, totalPremium: 2000 } }, employee);
  await service.update(id, { newPolicy: { insurer: 'Digit', hasCashback: true, cashbackAmount: 300, totalPremium: 2000 } }, user);
  await service.update(id, { newPolicy: { insurer: 'Digit', hasCashback: false, cashbackAmount: 300, totalPremium: 2000 } }, user);
  await service.updatePayment(id, { collectedAmount: 1000 }, employee);
  const row = { insurer: 'Digit', policyType: 'Comprehensive', odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50 };
  await service.saveQuotationComparison(id, { ccGvw: '110', rows: [row] }, employee);
  await service.saveQuotationComparison(id, { ccGvw: '110', rows: [{ ...row, customOffer: 200 }] }, employee);
  await service.saveQuotationComparison(id, { ccGvw: '110', rows: [{ ...row, customOffer: 200 }] }, employee);
  await service.recordSent(id, 'quotation', 'whatsapp', employee);
  // Referred by an Askus Partner, the same commission is shared half and half.
  const referred = await service.create({ ticketType: 'Insurance', title: 'Bike', customerName: 'Ravi', customerMobile: '9000000002', vehicleRegNo: 'TN38CL6130', vehicleName: 'Honda Shine' }, employee) as Any;
  await db.getRepository(Ticket).update(referred.id, { newPolicy: { isReferral: true, referralPartnerId: '00000000-0000-4000-8000-000000000009' } });
  expect((await service.saveQuotationComparison(referred.id, { ccGvw: '110', rows: [row] }, employee) as Any).data.rows[0]).toMatchObject({ margin: 500, offer: 500, payable: 1860 });

  const lines = await said(id);
  for (const line of [
    'Eve entered Customer cashback: ₹500', 'Sam changed Customer cashback from ₹500 to ₹300', 'Sam removed Customer cashback (was ₹300)',
    'Eve changed Collected amount from ₹0 to ₹1,000', 'Eve changed Digit quote: Customer discount from ₹600 to ₹200',
    'Eve opened WhatsApp to send the quotation: Digit ₹2,160',
  ]) expect(lines.filter((l: string) => l === line)).toEqual([line]);
  // The collection reports add these rows up, so they stay plain numbers.
  expect(await db.getRepository(TicketHistory).findOneBy({ ticketId: id, fieldChanged: 'collected amount' })).toMatchObject({ oldValue: '0', newValue: '1000' });
  // Staff see only comments here; the full log is for admins.
  expect(((await service.findOne(id, employee)) as Any).activityLog).toEqual([]);

  await activity.log(user, { module: 'auth', action: 'auth.login', summary: 'Signed in' });
  await activity.log(user, { module: 'tickets', action: 'x', summary: 'No amounts', metadata: { a: 1 } });
  const feed = (await activity.list(user, { amounts: true })).items;
  expect(feed).toHaveLength(8);
  expect(feed.some((i) => i.summary.includes('changed Customer cashback from ₹500 to ₹300') && i.actorName === 'Sam')).toBe(true);
});

it('records amounts entered while creating the work item', async () => {
  const { id } = await service.create({ ticketType: 'Office', title: 'Paper', officeTicketData: { totalAmount: 450, quantity: 3 } }, user) as Any;
  expect(await said(id)).toEqual(['Sam entered Total amount: ₹450']);
});

it('records which employee paid for the customer, and holds the payment open until the money is back', async () => {
  const add = (fullName: string, role: Role) => db.getRepository(User).save({ fullName, email: `${fullName}@example.test`, roles: [role] } as never) as unknown as Promise<{ id: string }>;
  const payer = await add('Payer', Role.Employee);
  const partner = await add('Partner', Role.Agent);
  const { id } = await service.create({ ticketType: 'Insurance', title: 'Bike', customerName: 'C', customerMobile: '9000000001', vehicleRegNo: 'TN01ZZ0001', vehicleName: 'Honda Shine' }, user) as { id: string };
  const details = { insurer: 'Digit', totalPremium: 100, paidByStaff: true, staffRepaid: false };
  await expect(service.update(id, { newPolicy: { ...details, staffPayerId: partner.id } }, user)).rejects.toThrow('Choose the Askus employee who paid.');
  await service.update(id, { newPolicy: { ...details, staffPayerId: payer.id, staffPayerName: 'Someone else' } }, user);
  expect(((await service.findOne(id, user)) as { newPolicy: object }).newPolicy).toMatchObject({ staffPayerName: 'Payer', staffRepaid: false });
  await expect(service.updatePayment(id, { collectedAmount: 100, collected: true }, user)).rejects.toThrow(/Still needed: Money received from the customer/);
  await db.getRepository(User).update(payer.id, { isActive: false });
  await service.update(id, { newPolicy: { ...details, staffPayerId: payer.id, staffRepaid: true, staffRepaidMode: 'Cash' } }, user);
  await service.updatePayment(id, { collectedAmount: 100, collected: true }, user);
  // Changed back to "Not yet" after the tick: it can be neither resolved nor closed.
  await service.update(id, { newPolicy: { ...details, staffPayerId: payer.id } }, user);
  for (const status of ['Resolved', 'Closed'] as const) await expect(service.updateStatus(id, status, 'done', user)).rejects.toThrow('Collect the money from the customer');
  await service.update(id, { newPolicy: { ...details, staffPayerId: payer.id, staffRepaid: true, staffRepaidMode: 'Cash' } }, user);
  const log = ((await service.findOne(id, user)) as unknown as { history: { fieldChanged: string; oldValue: string | null; newValue: string | null }[] }).history.map((h) => [h.fieldChanged, h.oldValue, h.newValue]);
  expect(log).toEqual(expect.arrayContaining([['amount:Paid by Askus employee', null, 'Payer'], ["amount:Customer's money received by the employee", 'No', 'Yes'], ['amount:Customer paid the employee by', null, 'Cash']]));
});

describe('locks on money and policy details', () => {
  const policy = { insurer: 'Digit', totalPremium: 34428, hasCashback: true, cashbackAmount: 600, totalCommission: 1000, expiryDate: '2098-12-26' };
  const row = (id: string) => db.getRepository(Ticket).findOneByOrFail({ id }) as Any;
  const make = async (reg: string) => {
    const { id } = await service.create({ ticketType: 'Insurance', title: 'B', customerName: 'C', customerMobile: '9000000001', vehicleRegNo: reg, vehicleName: 'Shine' }, employee) as Any;
    await service.update(id, { newPolicy: policy }, employee);
    return id as string;
  };

  it('adds up the money received, and keeps a cancelled entry with its reason', async () => {
    const id = await make('TN01ZZ0101');
    await service.addReceipt(id, { amount: 25000, receivedOn: '2026-12-01', mode: 'Cash' }, employee);
    await expect(service.addReceipt(id, { amount: 88280 }, employee)).rejects.toThrow('Only ₹8,828 is left');
    await expect(service.addReceipt(id, { amount: 1, receivedOn: '2099-01-01' }, employee)).rejects.toThrow('future');
    await expect(service.updatePayment(id, { collected: true }, employee)).rejects.toThrow('₹8,828 remaining');
    await expect(service.updatePayment(id, { collectedAmount: 3382 }, employee)).rejects.toThrow('cannot be lowered');
    // Two at once both count.
    await Promise.all([service.addReceipt(id, { amount: 828 }, employee), service.addReceipt(id, { amount: 7000 }, employee)]);
    const wrong = (await row(id)).payment.receipts.find((r: Any) => r.amount === 828);
    await service.cancelReceipt(id, wrong.id, 'Typed twice', employee);
    await expect(service.cancelReceipt(id, wrong.id, 'Again', employee)).rejects.toThrow('already cancelled');
    const { payment } = await row(id);
    expect(payment.collectedAmount).toBe(32000);
    expect(payment.receipts).toHaveLength(3);
    expect(payment.receipts[0]).toMatchObject({ amount: 25000, receivedOn: '2026-12-01', mode: 'Cash', byName: employee.name });
    expect(payment.receipts.find((r: Any) => r.id === wrong.id).cancelled).toMatchObject({ byName: employee.name, reason: 'Typed twice' });
    // The list itself cannot be sent in.
    await service.updatePayment(id, { receipts: [] }, employee);
    expect((await row(id)).payment.receipts).toHaveLength(3);
  });

  it('gives the cashback one way only, and never more than the commission', async () => {
    const id = await make('TN01ZZ0104');
    const net = async (cashbackGiven: string) => { await service.update(id, { newPolicy: { ...policy, cashbackGiven, cashbackMode: 'Cash', cashbackPaidOn: '2026-12-27' } }, employee); return (await row(id)).newPolicy; };
    // Taken off: the customer owes the rest, and no payment of it is kept.
    expect(await net('discount')).not.toHaveProperty('cashbackMode');
    await service.addReceipt(id, { amount: 33828 }, employee);
    await service.updatePayment(id, { collected: true }, employee);
    // Sent instead: the whole premium is owed, so the tick goes.
    expect(await net('sent')).toMatchObject({ cashbackMode: 'Cash' });
    expect((await row(id)).payment.collected).toBe(false);
    await expect(service.updatePayment(id, { collected: true }, employee)).rejects.toThrow('₹600 remaining');
    const refused = 'more than the total commission';
    await expect(service.update(id, { newPolicy: { ...policy, totalCommission: 100 } }, employee)).rejects.toThrow(`₹500 ${refused} of ₹100`);
    const partner = await db.getRepository(User).save({ fullName: 'Ref', email: 'ref@example.test', roles: [Role.Agent] } as never) as unknown as { id: string };
    const referred = { ...policy, isReferral: true, referralPartnerId: partner.id };
    await expect(service.update(id, { newPolicy: { ...referred, referralCommission: 401 } }, employee)).rejects.toThrow(`₹1 ${refused}`);
    await service.update(id, { newPolicy: { ...referred, referralCommission: 400 } }, employee);
    // One saved before this rule can still be saved, unless it gets worse.
    await db.getRepository(Ticket).update(id, { newPolicy: { ...policy, totalCommission: 100 } } as Any);
    await service.update(id, { newPolicy: { ...policy, totalCommission: 100, policyNumber: 'P1' } }, employee);
    await expect(service.update(id, { newPolicy: { ...policy, totalCommission: 90 } }, employee)).rejects.toThrow(refused);
  });

  it('repairs a total entered before the list existed, although it was ticked', async () => {
    const id = await make('TN01ZZ0102');
    await db.getRepository(Ticket).update(id, { payment: { amount: 0, paymentStatus: 'Paid', collected: true, collectedAmount: 3382 } } as Any);
    await service.cancelReceipt(id, 'opening', 'Wrong amount', employee);
    await service.addReceipt(id, { amount: 33828 }, employee);
    expect((await row(id)).payment).toMatchObject({ collectedAmount: 33828, collected: false, paymentStatus: 'Pending' });
    await service.updatePayment(id, { collected: true }, employee);
    expect((await row(id)).payment).toMatchObject({ collected: true, paymentStatus: 'Paid' });
  });

  it('locks the amounts once ticked, the details once resolved, and everything once closed', async () => {
    const id = await make('TN01ZZ0103');
    await service.addReceipt(id, { amount: 33828 }, employee);
    await service.updatePayment(id, { collected: true }, employee);
    const [entry] = (await row(id)).payment.receipts;
    for (const change of [() => service.addReceipt(id, { amount: 1 }, employee), () => service.cancelReceipt(id, entry.id, 'x', employee),
      () => service.updatePayment(id, { collectedAmount: 40000 }, employee), () => service.update(id, { payment: { collected: false } }, employee)]) {
      await expect(change()).rejects.toThrow(/ticked, so the payment is locked/);
    }
    await expect(service.updatePayment(id, { collected: false }, employee)).rejects.toThrow('Say why');
    // A higher premium leaves money to collect, so the tick goes.
    await service.update(id, { newPolicy: { ...policy, totalPremium: 35000 } }, employee);
    expect((await row(id)).payment).toMatchObject({ collected: false, paymentStatus: 'Pending' });
    await service.update(id, { newPolicy: policy }, employee);
    await service.updatePayment(id, { collected: true }, employee);

    await service.updateStatus(id, 'Resolved', 'done', employee);
    await expect(service.update(id, { newPolicy: { ...policy, totalCommission: 950 } }, employee)).rejects.toThrow('Reopen it to change: total commission');
    await expect(service.updatePayment(id, { collected: false, reason: 'x' }, employee)).rejects.toThrow('Reopen it');
    await expect(service.addReceipt(id, { amount: 1 }, employee)).rejects.toThrow('Reopen it');
    // What is still empty can be completed, so that it can be closed.
    await service.update(id, { newPolicy: { ...policy, policyNumber: 'P7' } }, employee);
    expect((await row(id)).newPolicy.policyNumber).toBe('P7');

    await db.getRepository(Ticket).update(id, { status: 'Closed' });
    for (const who of [employee, user]) {
      await expect(service.update(id, { newPolicy: { ...policy, policyNumber: 'P7', totalCommission: 950 } }, who)).rejects.toThrow('An Admin has to reopen it');
      await expect(service.updatePayment(id, { collected: false, reason: 'x' }, who)).rejects.toThrow('An Admin has to reopen it');
      await expect(service.addReceipt(id, { amount: 1 }, who)).rejects.toThrow('An Admin has to reopen it');
    }
    await expect(service.updateStatus(id, 'Reopened', 'wrong commission', employee)).rejects.toThrow('Only an Admin or Super Admin can reopen');
    await expect(service.updateStatus(id, 'Reopened', '', user)).rejects.toThrow('Add a comment');
    await service.updateStatus(id, 'Reopened', 'wrong commission', user);
    await service.update(id, { newPolicy: { ...policy, policyNumber: 'P7', totalCommission: 900 } }, employee);
    await service.updatePayment(id, { collected: false, reason: 'Cheque bounced' }, employee);
    await service.cancelReceipt(id, entry.id, 'Cheque bounced', employee);
    expect(await row(id)).toMatchObject({ status: 'Reopened', payment: { collected: false, collectedAmount: 0 }, newPolicy: { totalCommission: 900 } });
  });
});

it('reports a month of work person by person: everyone for an Admin, only oneself otherwise', async () => {
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);
  const people = db.getRepository(User);
  const add = async (fullName: string, role: Role) => (await people.save({ fullName, email: `${fullName}@example.test`, roles: [role] } as Any) as Any).id as string;
  const [asha, bala] = [await add('Asha', Role.Employee), await add('Bala', Role.Agent)];
  const actor = { id: asha, name: 'Asha', roles: [Role.Employee], permissions: ['tickets'] } as unknown as AuthUser;
  const { id, ticketNumber } = await service.create({ ticketType: 'General', title: 'Files', customerName: '=1+1', customerMobile: '9000000002' }, actor) as Any;
  await service.create({ ticketType: 'General', title: 'Other', customerName: 'Mani', customerMobile: '9000000003' }, user);
  await service.updatePayment(id, { collectedAmount: 700 }, actor);
  await db.getRepository(TicketHistory).save({ ticketId: id, changedById: asha, changedByName: 'Asha', fieldChanged: 'status', oldValue: 'Open', newValue: 'Closed' });
  const log = (module: string, action: string, summary: string) => activity.log(actor, { module: module as never, action, summary, ...(module === 'tickets' ? { entityType: 'ticket', entityId: id, entityLabel: ticketNumber } : {}) });
  await log('auth', 'auth.login', 'Signed in');
  await log('tickets', 'ticket.status_changed', 'Closed it');
  await log('tickets', 'tickets.viewed', 'Opened it');
  await log('leads', 'lead.claimed', 'Took a lead');

  const read = async (onlyId?: string) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await staffWorkXlsx(month, await staffWorkRecords(db.manager, month, onlyId)) as never);
    return (name: string) => {
      const rows = (wb.getWorksheet(name)!.getSheetValues() as Any[]).slice(1);
      return rows.slice(1).map((r) => Object.fromEntries(rows[0].slice(1).map((h: string, i: number) => [h, r[i + 1]])));
    };
  };
  const all = await read();
  const row = (sheet: Any[], name: string) => sheet.find((r) => r.Name === name);
  expect(row(all('Summary'), 'Asha')).toMatchObject({ Role: 'Employee', 'Days worked': 1, 'Work items created': 1, 'Work items handled': 1, 'Work items closed': 1, 'Amount collected': 700, 'Actions: Leads': 1 });
  expect(row(all('Summary'), 'Bala')).toMatchObject({ Role: 'Askus Partner', 'All actions': 0 }); // shown even with nothing done
  expect(row(all('Work items'), 'Asha')).toMatchObject({ 'Work item': ticketNumber, Customer: '=1+1', 'Created it': 'Yes', 'Closed it': 'Yes', 'Amount collected': 700 });
  expect(all('All actions').map((r) => r['What was done'])).toEqual(expect.arrayContaining(['Signed in', 'Closed it', 'Took a lead']));
  expect(all('All actions').map((r) => r['What was done'])).not.toContain('Opened it');

  const own = await read(asha);
  for (const name of ['Summary', 'Day by day', 'Work items', 'All actions']) expect([...new Set(own(name).map((r) => r.Name))].filter((n) => n !== 'Total')).toEqual(['Asha']);
  expect(own('Work items').filter((r) => r['Work item'])).toHaveLength(1);
  expect((await read(bala))('Work items')).toEqual([]);
});
