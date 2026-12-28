/** The company contacts book, on a table built by the real migration. Runs on its own Postgres database, dropped and recreated on every run. */
import 'reflect-metadata';
import { join } from 'path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { ValidationPipe } from '@nestjs/common';
import { AuthUser } from '../src/common/access';
import { ensureSchemas } from '../src/common/ensure-schemas';
import { Role } from '../src/common/roles';
import { SnakeNamingStrategy } from '../src/common/snake-naming.strategy';
import { cleanPhone, CompanyContactDto } from '../src/company-contacts/company-contacts.dto';
import { CompanyContact } from '../src/company-contacts/company-contacts.entities';
import { CompanyContactsService } from '../src/company-contacts/company-contacts.service';
import { AddCompanyContacts1800000000000 } from '../src/migrations/1800000000000-AddCompanyContacts';

require('dotenv').config({ path: join(__dirname, '..', '.env') });

const TEST_DB = 'askus_company_contacts_test';
const at = (db: string) => { const u = new URL(process.env.DATABASE_URL!); u.pathname = `/${db}`; return u.toString(); };
const who = (n: number, role: Role) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, name: role, roles: [role], permissions: [] }) as unknown as AuthUser;
const [admin, employee, other, partner] = [who(1, Role.Admin), who(2, Role.Employee), who(3, Role.Employee), who(4, Role.Agent)];
const logs: { action: string; summary: string }[] = [];
let db: DataSource;
let service: CompanyContactsService;

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const input = (more: Record<string, unknown> = {}) => pipe.transform({
  name: ' Praveen ', role: 'Manager', company: 'Oriental Insurance', companyType: 'Insurance company', purposes: ['Quotation', 'Claims'], phone: '+91 98765 43210', email: 'Praveen@Example.com', ...more,
}, { type: 'body', metatype: CompanyContactDto }) as Promise<CompanyContactDto>;

beforeAll(async () => {
  const c = new Client({ connectionString: at('postgres') });
  await c.connect();
  await c.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${TEST_DB}`);
  await c.end();
  await ensureSchemas(at(TEST_DB), false);
  db = await new DataSource({
    type: 'postgres', url: at(TEST_DB), namingStrategy: new SnakeNamingStrategy(), uuidExtension: 'pgcrypto', entities: [CompanyContact], migrations: [AddCompanyContacts1800000000000],
  }).initialize();
  await db.runMigrations();
  service = new CompanyContactsService(db.getRepository(CompanyContact), { log: async (_u: unknown, e: never) => { logs.push(e); } } as never);
}, 120_000);
afterAll(async () => { await db?.destroy(); });

it('reads one number however it is typed, and leaves landlines and toll-free numbers alone', () => {
  expect(['+91 98765 43210', '098765-43210', '9876543210', '919876543210', '0422 2345678', '1800 118 485'].map(cleanPhone)).toEqual(['9876543210', '9876543210', '9876543210', '9876543210', '04222345678', '1800118485']);
});

it('asks for every detail that is needed, and refuses a wrong phone or email', async () => {
  for (const gap of [{ name: ' ' }, { role: '' }, { company: '' }, { companyType: 'Friend' }, { purposes: [] }, { purposes: ['Tea'] }, { phone: '12345' }, { phone: undefined }, { email: 'praveen' }, { email: undefined }, { createdByName: 'x' }]) {
    await expect(input(gap)).rejects.toThrow();
  }
  await expect(input({ altPhone: '', branch: '', notes: null })).resolves.toMatchObject({ name: 'Praveen', phone: '9876543210', altPhone: null });
});

it('is shared by the staff: anyone adds and corrects, only an Admin deletes, a partner sees nothing', async () => {
  const c = await service.create(employee, await input());
  expect(c).toMatchObject({ name: 'Praveen', email: 'praveen@example.com', purposes: ['Quotation', 'Claims'], isActive: true, createdByName: employee.name });

  await expect(service.create(other, await input({ name: 'P', company: 'oriental insurance', phone: '9876543210' }))).rejects.toThrow('Praveen (Manager) at Oriental Insurance already has this phone number.');
  await service.create(other, await input({ name: 'Anita', company: 'Digit' }));
  expect((await service.list(other)).map((x) => x.name)).toEqual(['Anita', 'Praveen']);

  // Saving the same details again is not a change; moving someone out keeps them.
  logs.length = 0;
  await service.update(other, c.id, await input());
  expect(logs).toHaveLength(0);
  await service.update(other, c.id, await input({ isActive: false, branch: 'Coimbatore' }));
  expect(logs.map((l) => l.summary)).toEqual(['Changed company contact Praveen (Oriental Insurance): branch, active']);

  await expect(service.remove(employee, c.id)).rejects.toThrow('Only an Admin can delete');
  for (const run of [() => service.list(partner), () => service.remove(partner, c.id)]) await expect(run()).rejects.toThrow();
  await expect(service.create(partner, await input({ phone: '9876500000' }))).rejects.toThrow('only for Askus staff');
  await service.remove(admin, c.id);
  await expect(service.update(admin, c.id, await input())).rejects.toThrow('This contact was deleted.');
});
