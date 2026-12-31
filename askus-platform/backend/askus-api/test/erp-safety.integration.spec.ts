/** Who reaches the business apps' data, and what may still be changed once it is decided or paid. The whole API runs on a database of its own. */
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { Role } from '../src/common/roles';
import { start } from './khata/setup';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let api: Awaited<ReturnType<typeof start>>;
let db: DataSource;
const token = (n: number, roles: Role[], permissions: string[] = []) =>
  api.app.get(JwtService).sign({ sub: `00000000-0000-4000-8000-0000000000${n}`, roles, permissions, name: `Person ${n}` });
const erp = (who: string | undefined, method: string, path: string, body?: unknown) => api.askus(method, `/business${path}`, body, who);
let boss: string;
let admin: string;
const outsiders: Record<string, string | undefined> = {};

beforeAll(async () => {
  api = await start('erp', { BUSINESS_DEMO_SEED: 'true' }); // the sample staff and customers
  db = api.app.get(DataSource);
  await db.query(`INSERT INTO identity.users (id, full_name, mobile, roles)
    SELECT ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'Person ' || n, '+9190000000' || n, 'ADMIN' FROM generate_series(10, 11) n`);
  boss = token(10, [Role.SuperAdmin]);
  admin = token(11, [Role.Admin]);
  Object.assign(outsiders, {
    employee: token(12, [Role.Employee], ['payments', 'tickets']), partner: token(13, [Role.Agent], ['payments']),
    'insurance admin': token(14, [Role.InsuranceAdmin]), customer: token(15, [Role.Customer], ['payments']), nobody: undefined, 'made-up token': 'a.b.c',
  });
});
afterAll(async () => { process.env.DISABLE_RATE_LIMIT = 'true'; await api?.app.close(); });

const rows = async (list: string) => (await erp(boss, 'GET', `/${list}`)).body as Any[];

describe('the business apps are for Admins and Super Admins', () => {
  it('nobody else can read, add, change or delete anything, whatever permissions they hold', async () => {
    const [customer] = await rows('cst_customers');
    for (const [who, t] of Object.entries(outsiders)) {
      const no = who === 'nobody' || who === 'made-up token' ? 401 : 403;
      const tried = [
        await erp(t, 'GET', ''), await erp(t, 'GET', '/cst_customers'), await erp(t, 'GET', '/hr_employees'), await erp(t, 'GET', '/acc_receipts'), await erp(t, 'GET', '/hr_leave_settings'),
        await erp(t, 'POST', '/crm_leads', { company: 'X' }), await erp(t, 'PATCH', `/cst_customers/${customer.id}`, { name: 'X' }), await erp(t, 'DELETE', `/cst_customers/${customer.id}`),
        await erp(t, 'GET', `/cst_customers/${customer.id}/comments`), await erp(t, 'POST', '/hr_payroll/month', { month: '2026-11', rows: [{}] }),
      ];
      expect([who, ...tried.map((r) => r.status)]).toEqual([who, ...tried.map(() => no)]);
    }
    expect((await rows('cst_customers')).find((c) => c.id === customer.id)).toEqual(customer);
  });
  it('an Admin and a Super Admin still work there', async () => {
    for (const t of [boss, admin]) {
      const made = await erp(t, 'POST', '/crm_sources', { name: `Source ${t === boss}` });
      expect([made.status, (await erp(t, 'PATCH', `/crm_sources/${made.body.id}`, { name: `Changed ${t === boss}` })).status, (await erp(t, 'DELETE', `/crm_sources/${made.body.id}`)).status]).toEqual([201, 200, 204]);
    }
  });
});

describe('a daily report', () => {
  for (const list of ['crm_day_closing', 'crm_cst_day_closing']) {
    it(`${list}: can be corrected while it waits, and is fixed once decided`, async () => {
      const [{ name: employee }] = await rows('hr_employees');
      const [seen] = await rows(list);
      const amount = Object.keys(seen).find((k) => typeof seen[k] === 'number')!;
      const { id: _id, createdAt: _at, status: _status, ...fields } = seen;
      const report = (n: number, date: string) => ({ ...fields, employee, employeeId: undefined, date, [amount]: n });
      const now = async (date: string) => { const all = (await rows(list)).filter((r) => r.employee === employee && r.date === date); return all.map((r) => [r.status, r[amount]]); };

      expect((await erp(admin, 'POST', `/${list}`, report(5, '2026-03-02'))).status).toBe(201);
      expect((await erp(admin, 'POST', `/${list}`, report(7, '2026-03-02'))).status).toBe(201);
      expect(await now('2026-03-02')).toEqual([['Pending', 7]]);

      for (const [decision, date] of [['Approved', '2026-03-02'], ['Rejected', '2026-03-03']]) {
        if (date === '2026-03-03') await erp(admin, 'POST', `/${list}`, report(7, date));
        const row = (await rows(list)).find((r) => r.employee === employee && r.date === date)!;
        expect((await erp(admin, 'PATCH', `/${list}/${row.id}`, { status: decision, stageComment: 'Checked' })).status).toBe(200);
        for (const t of [admin, boss]) {
          const again = await erp(t, 'POST', `/${list}`, { ...report(900, date), status: 'Approved' });
          expect([again.status, again.body.message]).toEqual([409, 'This has already been approved or rejected, so it cannot be sent again.']);
        }
        expect(await now(date)).toEqual([[decision, 7]]);
      }
    });
  }
});

describe('calculating a month of salaries', () => {
  const month = '2026-11';
  const slip = (employeeId: string, net: number) => ({ employeeId, gross: 30000, earned: net, net, lopDays: 0, payableDays: 25, processedOn: '2026-12-01' });
  const saved = async () => new Map((await rows('hr_payroll')).filter((r) => r.month === month).map((r) => [r.employeeId, [r.status, r.net]]));
  const run = (list: object[], m: unknown = month) => erp(admin, 'POST', '/hr_payroll/month', { month: m, rows: list });

  it('never loses anybody, leaves paid ones alone, and saves all or nothing', async () => {
    const staff = (await rows('hr_employees')).filter((e) => e.status === 'Active');
    const all = staff.map((e) => slip(e.id, 100));
    expect((await run(all)).body).toHaveLength(staff.length);

    const [paid, second] = await rows('hr_payroll');
    await erp(admin, 'PATCH', `/hr_payroll/${paid.id}`, { status: 'Paid', paidOn: '2026-12-02', stageComment: 'Sent' });
    for (let i = 1; i <= 8; i++) {
      const again = await run(staff.map((e) => slip(e.id, 100 + i)));
      expect([again.status, again.body.length]).toEqual([201, staff.length]);
    }
    const after = await saved();
    expect([after.size, after.get(paid.employeeId), after.get(second.employeeId)]).toEqual([staff.length, ['Paid', 100], ['Processed', 108]]);
    expect((await rows('hr_payroll')).find((r) => r.id === paid.id).paidOn).toBe('2026-12-02');
    // One salary sent by itself does not get round it either.
    expect((await erp(admin, 'POST', '/hr_payroll', { ...slip(paid.employeeId, 5), month, status: 'Processed' })).status).toBe(409);

    // One wrong figure: nothing at all changes.
    const bad = staff.map((e, i) => slip(e.id, i === staff.length - 1 ? 1e15 : 500));
    expect((await run(bad)).status).toBeGreaterThanOrEqual(400);
    expect(await saved()).toEqual(after);
  });

  it('two people calculating at the same time still leave one salary each', async () => {
    const staff = (await rows('hr_employees')).filter((e) => e.status === 'Active');
    const both = await Promise.all([200, 300].map((n) => run(staff.map((e) => slip(e.id, n)))));
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect((await rows('hr_payroll')).filter((r) => r.month === month)).toHaveLength(staff.length);
  });

  it('keeps what somebody who left since is owed, and drops people who had not joined', async () => {
    const [left, later, ...others] = (await rows('hr_payroll')).filter((r) => r.month === month && r.status !== 'Paid');
    await db.query(`UPDATE business.employees SET status = 'Resigned' WHERE id = $1`, [left.employeeId]);
    await db.query(`UPDATE business.employees SET join_date = '2026-12-05' WHERE id = $1`, [later.employeeId]);
    expect((await run(others.map((r) => slip(r.employeeId, 400)))).status).toBe(201);
    const after = await saved();
    expect([after.get(left.employeeId), after.has(later.employeeId), after.get(others[0].employeeId)]).toEqual([[left.status, left.net], false, ['Processed', 400]]);
  });

  it('refuses a list that makes no sense', async () => {
    const [e] = await rows('hr_employees');
    expect([(await run([])).status, (await run([slip(e.id, 1)], '2026-13')).status, (await run([slip(e.id, 1)], 5)).status, (await run([slip(e.id, 1), slip(e.id, 2)])).status]).toEqual([400, 400, 400, 400]);
  });
});

describe('the request limit', () => {
  const get = (t: string | undefined, path = '/business/crm_products') => fetch(`${api.root}${path}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} }).then((r) => r.status);
  const many = async (n: number, t?: string) => { const c: Record<number, number> = {}; for (let i = 0; i < n; i += 20) for (const s of await Promise.all(Array.from({ length: Math.min(20, n - i) }, () => get(t)))) c[s] = (c[s] ?? 0) + 1; return c; };
  beforeAll(() => { process.env.DISABLE_RATE_LIMIT = 'false'; });
  afterAll(() => { process.env.DISABLE_RATE_LIMIT = 'true'; });

  it('one busy person does not stop a colleague on the same connection', async () => {
    const [busy, colleague] = [token(20, [Role.Admin]), token(21, [Role.Admin])];
    expect(await many(310, busy)).toEqual({ 200: 300, 429: 10 });
    expect(await get(colleague)).toBe(200);
  });
  it('strangers and made-up tokens share the count of their address', async () => {
    expect(await many(100)).toEqual({ 401: 100 });
    const forged = await Promise.all(Array.from({ length: 30 }, (_, i) => get(new JwtService({ secret: 'guess' }).sign({ sub: `x${i}` }))));
    expect(forged.filter((s) => s === 429)).toHaveLength(10);
  });
  it('an account does not buy more guesses at a login code', async () => {
    const guess = (t: string) => api.askus('POST', '/auth/verify-otp', { identifier: '9000000001', code: '000000' }, t).then((r) => r.status);
    const tries = []; for (let i = 0; i < 12; i++) tries.push(await guess(token(30 + i, [Role.Employee])));
    expect(tries.slice(10)).toEqual([429, 429]);
  });
});
