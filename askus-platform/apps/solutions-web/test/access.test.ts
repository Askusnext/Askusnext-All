import { describe, expect, it } from 'vitest';
import { NAV_ITEMS, canOpen } from '../src/access';

const open = (role: string) => NAV_ITEMS.filter((i) => canOpen({ role: role as never, permissions: ['timesheet', 'users', 'reports', 'tickets'] }, i)).map((i) => i.to);

describe('who gets the Team Presence page', () => {
  it('only Admin and Super Admin; never Employee, Agent or a Customer-shaped session', () => {
    expect(open('SuperAdmin')).toContain('/presence');
    expect(open('Admin')).toContain('/presence');
    expect(open('Employee')).not.toContain('/presence');
    expect(open('Agent')).not.toContain('/presence');
    expect(open('Customer')).not.toContain('/presence');
  });

  it('holding every permission does not unlock it for Employees or Agents', () => {
    const everything = ['tickets', 'payments', 'timesheet', 'kb', 'users', 'reports', 'loans', 'insurance'];
    const item = NAV_ITEMS.find((i) => i.to === '/presence')!;
    expect(canOpen({ role: 'Employee', permissions: everything }, item)).toBe(false);
    expect(canOpen({ role: 'Agent', permissions: everything }, item)).toBe(false);
  });
});

describe('who gets the Documents library', () => {
  const item = NAV_ITEMS.find((i) => i.to === '/documents')!;
  it('Employees, Admins and Super Admins, even with no permissions granted', () => {
    for (const role of ['SuperAdmin', 'Admin', 'Employee']) expect(canOpen({ role: role as never, permissions: [] }, item)).toBe(true);
  });

  it('never Agents, customers or a signed-out visitor, whatever permissions they hold', () => {
    const everything = ['tickets', 'payments', 'timesheet', 'kb', 'users', 'reports', 'loans', 'insurance'];
    for (const role of ['Agent', 'Customer', undefined]) expect(canOpen({ role: role as never, permissions: everything }, item)).toBe(false);
    expect(canOpen(null, item)).toBe(false);
  });
});

it('gives Referral Commission to Admins and partners who work on tickets, never to Employees', () => {
  for (const role of ['SuperAdmin', 'Admin', 'Agent']) expect(open(role)).toContain('/referral-commissions');
  for (const role of ['Employee', 'Customer']) expect(open(role)).not.toContain('/referral-commissions');
  expect(canOpen({ role: 'Agent', permissions: [] }, NAV_ITEMS.find((i) => i.to === '/referral-commissions')!)).toBe(false);
});

it('shows the partner earning slab to partners and all staff', () => {
  for (const role of ['SuperAdmin', 'Admin', 'Employee', 'Agent']) expect(open(role)).toContain('/earning-slab');
});

it('keeps the company performance for the Super Admin', () => {
  expect(open('SuperAdmin')).toContain('/company-performance');
  for (const role of ['Admin', 'Employee', 'Agent']) expect(open(role)).not.toContain('/company-performance');
});

it('shows the performance of each person to an Admin and a Super Admin', () => {
  for (const role of ['SuperAdmin', 'Admin']) expect(open(role)).toContain('/performance');
  for (const role of ['Employee', 'Agent']) expect(open(role)).not.toContain('/performance');
});

it('shows Company Contacts to all staff, never to an Askus Partner', () => {
  for (const role of ['SuperAdmin', 'Admin', 'Employee']) expect(open(role)).toContain('/company-contacts');
  for (const role of ['Agent', 'Customer']) expect(open(role)).not.toContain('/company-contacts');
});
