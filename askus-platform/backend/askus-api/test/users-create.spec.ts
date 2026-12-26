import { ConflictException } from '@nestjs/common';
import { Role } from '../src/common/roles';
import { UsersService } from '../src/solutions/users.service';

const body = {
  name: 'Guna', email: 'partner@example.com', mobile: '9000000001', role: 'Agent' as const,
  aadhaarKey: 'aadhaar/11111111-1111-1111-1111-111111111111.jpg', aadhaarBackKey: 'aadhaar/22222222-2222-2222-2222-222222222222.jpg',
  panNumber: 'ABCDE1234F', panKey: 'pan/33333333-3333-3333-3333-333333333333.jpg', panBackKey: 'pan/44444444-4444-4444-4444-444444444444.jpg',
};
const superAdmin = { id: 'sa', roles: [Role.SuperAdmin] } as never;
const admin = { id: 'ad', roles: [Role.Admin] } as never;
const customer = () => ({ id: 'c1', mobile: '+919000000001', email: 'old@example.com', roles: [Role.Customer], isActive: true, userCode: null, passwordHash: 'x' });

function setup(existing: Record<string, unknown> | null) {
  const saved: any[] = [];
  const queries: string[] = [];
  const users = {
    findOne: jest.fn(async ({ where }: any) => (existing && where.mobile !== undefined ? existing : null)),
    create: jest.fn(() => ({})),
    save: jest.fn(async (u: any) => { saved.push(u); return { id: 'new', permissions: [], ...u }; }),
    query: jest.fn(async (sql: string) => { queries.push(sql); return [{ n: 7 }]; }),
  };
  const service = new UsersService(users as never, {} as never, { log: jest.fn() } as never, {} as never);
  return { service, saved, queries };
}

describe('adding a user whose number is already a customer', () => {
  it('adds the partner role to that account, keeps them a customer, and ends their old sign-ins', async () => {
    const { service, saved, queries } = setup(customer());
    await service.create(superAdmin, body);
    expect(saved[0]).toMatchObject({ id: 'c1', roles: [Role.Customer, Role.Agent], email: 'partner@example.com', userCode: 'ASPA000007', passwordHash: null, emailVerifiedAt: null, mobileVerifiedAt: null });
    expect(queries.some((q) => q.includes('identity.sessions'))).toBe(true);
  });
  it('lets only the Super Admin do it', async () => {
    const { service, saved } = setup(customer());
    await expect(service.create(admin, body)).rejects.toThrow('Ask the Super Admin');
    expect(saved).toHaveLength(0);
  });
  it('still refuses a number that belongs to staff or to a disabled account', async () => {
    for (const other of [{ ...customer(), roles: [Role.Employee] }, { ...customer(), isActive: false }]) {
      const { service, saved } = setup(other);
      await expect(service.create(superAdmin, body)).rejects.toThrow(ConflictException);
      expect(saved).toHaveLength(0);
    }
  });
  it('creates a new account when the number and email are free', async () => {
    const { service, saved, queries } = setup(null);
    await service.create(superAdmin, body);
    expect(saved[0]).toMatchObject({ roles: [Role.Agent], partnerCategory: 'FREELANCER' });
    expect(saved[0]).not.toHaveProperty('passwordHash');
    expect(queries.some((q) => q.includes('identity.sessions'))).toBe(false);
  });
});

describe('the code follows the role', () => {
  const recode = async (user: { userCode: string | null; roles: Role[] }) => {
    const { service } = setup(null);
    await (service as unknown as { ensureUserCode(u: unknown): Promise<void> }).ensureUserCode(user);
    return user.userCode;
  };
  it('gives an employee who becomes a partner an ASPA code', async () => {
    expect(await recode({ userCode: 'ASEM000001', roles: [Role.Agent] })).toBe('ASPA000007');
    expect(await recode({ userCode: 'ASEM000001', roles: [Role.Customer, Role.Agent] })).toBe('ASPA000007');
    expect(await recode({ userCode: 'ASPA000002', roles: [Role.Employee] })).toBe('ASEM000007');
  });
  it('keeps a code that already matches, and a customer-only account keeps what it has', async () => {
    expect(await recode({ userCode: 'ASPA000002', roles: [Role.Agent] })).toBe('ASPA000002');
    expect(await recode({ userCode: 'ASEM000001', roles: [Role.Customer] })).toBe('ASEM000001');
  });
});

describe('approving a request as a partner', () => {
  const approve = async (choice: object) => {
    const person = { ...customer(), approvalStatus: 'PENDING', createdBy: null };
    const users = { findOne: jest.fn(async () => person), save: jest.fn(async (u: unknown) => u), query: jest.fn(async () => [{ n: 7 }]) };
    return new UsersService(users as never, {} as never, { log: jest.fn() } as never, {} as never).review(admin, 'c1', true, { role: 'Agent', permissions: ['tickets'], ...choice });
  };
  it('keeps the kind of partner chosen: with targets, or a freelancer with none', async () => {
    expect(await approve({ partnerCategory: 'EXPERIENCED', experienceYears: 4 })).toMatchObject({ role: 'Agent', partnerCategory: 'EXPERIENCED', experienceYears: 4 });
    expect(await approve({ partnerCategory: 'FREELANCER', experienceYears: 4 })).toMatchObject({ role: 'Agent', partnerCategory: 'FREELANCER', experienceYears: null });
  });
});
