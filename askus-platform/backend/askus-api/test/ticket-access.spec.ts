import { AuthUser } from '../src/common/access';
import { Role } from '../src/common/roles';
import { TicketAccessService } from '../src/solutions/ticket-access.service';

const user = (role: Role) => ({ id: 'me', name: 'Me', roles: [role] }) as unknown as AuthUser;
const other = { createdById: 'x', assignedToId: 'y', isDraft: false };

describe('who may see and change a work item', () => {
  const service = new TicketAccessService({ find: async () => [{ team: 'Alphaa Insurance' }] } as never);

  it('lets an Admin view every team, but change only their own', async () => {
    const scope = await service.scopeFor(user(Role.Admin));
    const loan = { ...other, ticketType: 'Loans' as const };
    expect(service.canView(loan, scope)).toBe(true);
    expect(service.canAccess(loan, scope)).toBe(false);
    expect(service.canAccess({ ...other, ticketType: 'Insurance' }, scope)).toBe(true);
    expect(service.canAccess({ ...loan, assignedToId: 'me' }, scope)).toBe(true);
  });

  it('lets the insurance team work on an endorsement or claim linked to an insurance item, but not on other support work', async () => {
    const scope = await service.scopeFor(user(Role.Admin));
    expect(service.canAccess({ ...other, ticketType: 'Support', linkedTicketId: 'p' }, scope)).toBe(true);
    expect(service.canAccess({ ...other, ticketType: 'Support', linkedTicketId: null }, scope)).toBe(false);
    const employee = await service.scopeFor(user(Role.Employee));
    expect(service.canAccess({ ...other, ticketType: 'Support', linkedTicketId: 'p' }, employee)).toBe(false);
  });

  it('counts and lists the same items for an Admin: every team, not only their own', async () => {
    const qb = { andWhere: jest.fn().mockReturnThis() };
    service.restrictToView(qb as never, 't', await service.scopeFor(user(Role.Admin)));
    expect(qb.andWhere).not.toHaveBeenCalled();
    for (const role of [Role.Employee, Role.Agent]) {
      qb.andWhere.mockClear();
      service.restrictToView(qb as never, 't', await service.scopeFor(user(role)));
      expect(qb.andWhere).toHaveBeenCalledTimes(1);
    }
  });

  it("does not show an Admin another team's drafts", async () => {
    const scope = await service.scopeFor(user(Role.Admin));
    expect(service.canView({ ...other, ticketType: 'Loans', isDraft: true }, scope)).toBe(false);
  });

  it('lets a Super Admin view and change everything', async () => {
    const scope = await service.scopeFor(user(Role.SuperAdmin));
    expect(service.canView({ ...other, ticketType: 'Loans' }, scope)).toBe(true);
    expect(service.canAccess({ ...other, ticketType: 'Loans' }, scope)).toBe(true);
  });

  it.each([Role.Employee, Role.Agent])('keeps %s to their own items', async (role) => {
    const scope = await service.scopeFor(user(role));
    expect(service.canView({ ...other, ticketType: 'General' }, scope)).toBe(false);
    expect(service.canView({ ...other, ticketType: 'General', assignedToId: 'me' }, scope)).toBe(true);
  });
});
