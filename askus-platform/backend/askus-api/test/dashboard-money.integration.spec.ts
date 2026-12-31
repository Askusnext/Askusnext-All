/** The money on the Team dashboard against the Collections page, on a database of its own. */
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../src/common/roles';
import { start } from './khata/setup';

let api: Awaited<ReturnType<typeof start>>;
let db: DataSource;
let boss: string;
const me = '00000000-0000-4000-8000-000000000001';
beforeAll(async () => {
  api = await start('money');
  db = api.app.get(DataSource);
  await db.query(`INSERT INTO identity.users (id, full_name, mobile, roles) VALUES ($1, 'Boss', '+919000000001', 'SUPER_ADMIN')`, [me]);
  boss = api.app.get(JwtService).sign({ sub: me, roles: [Role.SuperAdmin], permissions: [], name: 'Boss' });
});
afterAll(() => api?.app.close());

const call = (method: string, path: string, body?: unknown) => api.askus(method, path, body, boss);
async function item(vehicleRegNo: string, amount: number) {
  const r = await call('POST', '/tickets', {
    title: 'Car', ticketType: 'Insurance', priority: 'Medium', status: 'Open', customerName: 'Mani', customerMobile: '9811112222', vehicleRegNo,
    policy: { insurer: 'Acko', policyType: 'Comprehensive', netPremium: amount, gst: 0, totalPremium: amount, startDate: '2026-01-21', expiryDate: '2027-01-20', insuranceStatus: 'Active' },
    payment: { amount, paymentStatus: 'Pending' },
  });
  expect(r.status).toBe(201);
  return r.body.id as string;
}
const shown = async () => {
  const [k, c] = [(await call('GET', '/dashboard/kpis')).body, (await call('GET', '/dashboard/collections')).body];
  return { dashboard: [k.premiumCollected, k.pendingPayments], collections: [c.achieved, c.pending] };
};

it('counts what was really paid and what is really owed, the same as the Collections page', async () => {
  const both = (collected: number, pending: number) => ({ dashboard: [collected, pending], collections: [collected, pending] });
  const a = await item('TN01AB1234', 10000);
  expect(await shown()).toEqual(both(0, 10000));
  expect((await call('POST', `/tickets/${a}/payment/receipts`, { amount: 6000, mode: 'Cash' })).status).toBe(201);
  expect(await shown()).toEqual(both(6000, 4000));

  const lost = await item('TN01AB9999', 20000);
  expect((await call('PUT', `/tickets/${lost}/status`, { status: 'Lost', note: 'Did not go ahead' })).status).toBe(200);
  expect(await shown()).toEqual(both(6000, 4000));

  expect((await call('POST', `/tickets/${a}/payment/receipts`, { amount: 4000.5 })).status).toBe(400); // more than is owed
  expect((await call('POST', `/tickets/${a}/payment/receipts`, { amount: 4000 })).status).toBe(201);
  expect(await shown()).toEqual(both(10000, 0));
});

it('still counts work closed before receipts were kept, and leaves out other kinds of work', async () => {
  const before = (await shown()).dashboard;
  const old = await item('TN01AB5555', 3000);
  await db.query(`UPDATE solutions.tickets SET status = 'Closed', payment = '{"amount": 3000, "paymentStatus": "Paid"}' WHERE id = $1`, [old]);
  const other = await item('TN01AB6666', 700);
  await db.query(`UPDATE solutions.tickets SET ticket_type = 'General' WHERE id = $1`, [other]);
  expect((await shown()).dashboard).toEqual([before[0] + 3000, before[1]]);
});

