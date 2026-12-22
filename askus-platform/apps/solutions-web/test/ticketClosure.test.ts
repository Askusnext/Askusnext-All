import { describe, expect, it } from 'vitest';
import { ticketClosureProblem } from '../src/lib/ticketClosure';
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
    expect(ticketClosureProblem(ticket(type, false, 100), true)).toMatch(/Payment collected/);
  });

  it('allows confirmed card payments, but preserves paid-status checks', () => {
    const base = ticket('CCSwipe', true, 100);
    const card = { ...base, payment: { ...base.payment, collectedAmount: 100 } };
    expect(ticketClosureProblem(card, true)).toBeNull();
    expect(ticketClosureProblem({ ...card, payment: { ...card.payment, paymentStatus: 'Pending' } }, true)).toMatch(/Paid/);
  });

  it('blocks closing while total less cashback is not fully collected', () => {
    const base = ticket('CCSwipe', true, 10000);
    const paying = (collectedAmount: number) => ({ ...base, payment: { ...base.payment, cashbackAmount: 500, collectedAmount } });
    expect(ticketClosureProblem(paying(6000), true)).toMatch(/3,500 remaining/);
    expect(ticketClosureProblem(paying(9500), true)).toBeNull();
  });

  it('keeps policy requirements and allows office work without collection', () => {
    expect(ticketClosureProblem(ticket('Insurance', true), true)).toMatch(/New Policy Details/);
    expect(ticketClosureProblem(ticket('General'), true)).toBeNull();
    expect(ticketClosureProblem(ticket('DailyActivity'), true)).toBeNull();
  });
});
