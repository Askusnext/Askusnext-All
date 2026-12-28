import { describe, expect, it } from 'vitest';
import { ownerProblem, ticketClosureProblem, ticketLostProblem, ticketResolveProblem } from '../src/lib/ticketClosure';
import type { TicketType } from '../src/types';

const ticket = (ticketType: TicketType, collected?: boolean, amount = 0) => ({
  ticketType, payment: { amount, paymentStatus: 'Paid' as const, collected }, documents: [],
});

describe('work item closure', () => {
  it.each<TicketType>(['General', 'DailyActivity', 'Insurance', 'CCSwipe', 'CCBillPayment'])('requires an admin for %s', (type) => {
    expect(ticketClosureProblem(ticket(type, true), false)).toMatch(/Only an Admin or Super Admin/);
  });

  it.each<TicketType>(['Insurance', 'NewInsurance', 'CCSwipe', 'CCBillPayment'])('requires explicit collection confirmation for %s, even at zero', (type) => {
    expect(ticketClosureProblem(ticket(type), true)).toMatch(/Payment collected/);
    expect(ticketClosureProblem(ticket(type, false, 100), true)).toMatch(/100 remaining/);
  });

  it('allows confirmed card payments, but preserves paid-status checks', () => {
    const base = ticket('CCSwipe', true, 100);
    const card = { ...base, payment: { ...base.payment, collectedAmount: 100 } };
    expect(ticketClosureProblem(card, true)).toBeNull();
    expect(ticketClosureProblem({ ...card, payment: { ...card.payment, paymentStatus: 'Pending' } }, true)).toMatch(/Paid/);
  });

  it('needs no separate Paid record for insurance once the payment is collected', () => {
    const t = ticket('Insurance', true);
    expect(ticketClosureProblem({ ...t, payment: { ...t.payment, paymentStatus: 'Pending' } }, true)).toMatch(/New Policy Details before closing/);
  });

  it('blocks closing while total less cashback is not fully collected', () => {
    const base = ticket('CCSwipe', true, 10000);
    const paying = (collectedAmount: number) => ({ ...base, payment: { ...base.payment, cashbackAmount: 500, collectedAmount } });
    expect(ticketClosureProblem(paying(6000), true)).toMatch(/3,500 remaining/);
    expect(ticketClosureProblem(paying(9500), true)).toBeNull();
  });

  it('blocks resolving until the whole amount is collected', () => {
    const t = ticket('Insurance');
    const paid = (collectedAmount: number, collected?: boolean) => ({ ...t, newPolicy: { totalPremium: 10000, hasCashback: true, cashbackAmount: 500 }, payment: { ...t.payment, collectedAmount, collected } });
    expect(ticketResolveProblem(paid(6000))).toMatch(/3,500 remaining.*before resolving/);
    expect(ticketResolveProblem(paid(9500))).toMatch(/Payment collected/);
    expect(ticketResolveProblem(paid(9500, true))).toBeNull();
    const byStaff = { ...paid(9500, true), newPolicy: { ...paid(9500).newPolicy, paidByStaff: true, staffRepaid: false } };
    expect(ticketResolveProblem(byStaff)).toMatch(/Collect the money from the customer before resolving/);
    expect(ticketClosureProblem(byStaff, true)).toMatch(/Collect the money from the customer before closing/);
    expect(ticketResolveProblem({ ...byStaff, newPolicy: { ...byStaff.newPolicy, staffRepaid: true } })).toBeNull();
    expect(ticketResolveProblem(ticket('Insurance', true))).toMatch(/total premium/);
    expect(ticketResolveProblem(ticket('Support'))).toBeNull();
  });

  it('keeps policy requirements and allows office work without collection', () => {
    expect(ticketClosureProblem(ticket('Insurance', true), true)).toMatch(/New Policy Details/);
    expect(ticketClosureProblem(ticket('General'), true)).toBeNull();
    expect(ticketClosureProblem(ticket('DailyActivity'), true)).toBeNull();
  });
});

it('lets only a customer who has not paid or bought be marked Lost, and wants an owner before an Admin finishes', () => {
  const open = { ...ticket('Insurance'), payment: { amount: 100, paymentStatus: 'Pending' as const } };
  expect(ticketLostProblem(open)).toBeNull();
  expect(ticketLostProblem({ ...open, payment: { ...open.payment, collectedAmount: 400 } })).toMatch(/₹400 has been received/);
  expect(ticketLostProblem({ ...open, newPolicy: { policyNumber: 'P1' } })).toMatch(/already been bought/);
  expect(ticketLostProblem(ticket('General'))).toMatch(/Only work for a customer/);
  expect([ownerProblem({ ticketType: 'Insurance' }, true), ownerProblem({ ticketType: 'Insurance' }, false), ownerProblem({ ticketType: 'Insurance', assignedToId: 'x' }, true), ownerProblem({ ticketType: 'General' }, true)]
    .map(Boolean)).toEqual([true, false, false, false]);
});
