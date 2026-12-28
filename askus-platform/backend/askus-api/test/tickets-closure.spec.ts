import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { AuthUser } from '../src/common/access';
import { Role } from '../src/common/roles';
import { User } from '../src/identity/identity.entities';
import { ActivityService } from '../src/activity/activity.service';
import { StorageService } from '../src/storage/storage.service';
import { CounterService } from '../src/solutions/counter.service';
import { TicketAccessService } from '../src/solutions/ticket-access.service';
import { TicketsService } from '../src/solutions/tickets.service';
import { SolutionsCustomer, SolutionsVehicle, Ticket, TicketType } from '../src/solutions/solutions.entities';
import { TicketComment, TicketHistory } from '../src/solutions/ticketing.entities';

const user = (role: Role): AuthUser => ({ id: 'staff-1', name: 'Staff', roles: [role], permissions: ['tickets'] });
const cashback = { customerAmount: 0, partnerAmount: 0 };

describe('ticket closure enforcement', () => {
  let service: TicketsService;
  let ticket: Ticket;
  const save = jest.fn(async (row) => row);
  const historySave = jest.fn(async (row) => row);
  const repository = { findOne: jest.fn(), save };
  const records = { create: jest.fn((row) => row), save: historySave, findOne: jest.fn(async () => null), find: jest.fn(async () => []), delete: jest.fn() };
  const manager = {
    getRepository: (entity: unknown) => entity === Ticket ? repository : records,
    transaction: jest.fn(),
  };
  const putObject = jest.fn();
  const counter = { nextTicketNumber: jest.fn() };

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    ticket = Object.assign(new Ticket(), {
      id: 'ticket-1', ticketNumber: 'TKT-1', ticketType: 'CCSwipe', status: 'Open', assignedToId: 'staff-1', assignedToName: 'Staff',
      payment: { amount: 0, paymentStatus: 'Paid' }, documents: [], isDraft: false,
    });
    repository.findOne.mockImplementation(async () => ticket);
    manager.transaction.mockImplementation(async (fn) => fn(manager));
    const module = await Test.createTestingModule({
      providers: [
        TicketsService,
        { provide: getRepositoryToken(Ticket), useValue: { ...repository, manager } },
        ...[TicketHistory, TicketComment, SolutionsCustomer, SolutionsVehicle, User].map((entity) => ({
          provide: getRepositoryToken(entity), useValue: records,
        })),
        { provide: CounterService, useValue: counter },
        { provide: TicketAccessService, useValue: { scopeFor: jest.fn(), canAccess: () => true } },
        { provide: ActivityService, useValue: { logAmounts: jest.fn() } },
        { provide: StorageService, useValue: { putObject } },
      ],
    }).compile();
    service = module.get(TicketsService);
  });

  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  it.each([Role.Employee, Role.Agent, Role.InsuranceAdmin])('rejects Closed creation for %s before any writes', async (role) => {
    for (const ticketType of ['General', 'DailyActivity', 'Insurance']) {
      await expect(service.create({ ticketType, status: 'Closed' }, user(role))).rejects.toThrow(ForbiddenException);
    }
    expect(counter.nextTicketNumber).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it.each([false, true])('rejects employee closure through general updates, including draft finalization (%s)', async (draft) => {
    ticket.isDraft = draft;
    await expect(service.update(ticket.id, { status: 'Closed', ...(draft ? { isDraft: false } : {}) }, user(Role.Employee))).rejects.toThrow(ForbiddenException);
    expect(save).not.toHaveBeenCalled();
  });

  it('rejects employee closure through the status endpoint for daily activities too', async () => {
    ticket.ticketType = 'DailyActivity';
    await expect(service.updateStatus(ticket.id, 'Closed', undefined, user(Role.Employee))).rejects.toThrow(ForbiddenException);
    expect(save).not.toHaveBeenCalled();
  });

  it.each<TicketType>(['Insurance', 'NewInsurance', 'CCSwipe', 'CCBillPayment'])('requires a saved checkbox for %s, including zero-amount paid tickets', async (type) => {
    ticket.ticketType = type;
    for (const collected of [undefined, false]) {
      ticket.payment.collected = collected;
      await expect(service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.Admin), cashback)).rejects.toThrow(/Payment collected/);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it.each([Role.Admin, Role.SuperAdmin])('allows %s to close a confirmed card payment and persists the closure', async (role) => {
    await service.updatePayment(ticket.id, { collected: true }, user(Role.Employee));
    expect(ticket.payment.collected).toBe(true);
    expect(historySave).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ fieldChanged: 'payment collected', oldValue: 'false', newValue: 'true' }),
    ]));
    await service.updateStatus(ticket.id, 'Closed', 'Checked', user(role), cashback);
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'Closed', closedAt: expect.any(Date) }));
  });

  it('checks the payment being saved with closure, not a stale saved confirmation', async () => {
    ticket.payment.collected = true;
    await expect(service.update(ticket.id, {
      status: 'Closed', note: 'Checked', cashback,
      payment: { ...ticket.payment, collected: false },
    }, user(Role.Admin))).rejects.toThrow(/Payment collected/);
    expect(save).not.toHaveBeenCalled();
  });

  it('rejects string and null checkbox values through both payment and creation APIs', async () => {
    for (const collected of ['true', 'false', 1, null]) {
      await expect(service.updatePayment(ticket.id, { collected }, user(Role.Employee))).rejects.toThrow(BadRequestException);
      await expect(service.create({ ticketType: 'General', payment: { collected } }, user(Role.Admin))).rejects.toThrow(BadRequestException);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it('preserves the paid-status requirement after collection is confirmed', async () => {
    ticket.payment = { amount: 100, paymentStatus: 'Pending', collected: true, collectedAmount: 100 };
    await expect(service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.Admin), cashback)).rejects.toThrow(/Paid/);
  });

  it('closes confirmed insurance only after the policy requirements are satisfied', async () => {
    ticket.ticketType = 'Insurance';
    ticket.payment.collected = true;
    ticket.payment.collectedAmount = 118;
    await expect(service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.SuperAdmin))).rejects.toThrow(/New Policy Details/);
    ticket.newPolicy = {
      insurer: 'Test Insurer', policyNumber: 'P1', coverType: 'Comprehensive',
      startDate: '2098-01-01', expiryDate: '2099-01-01', idv: 500000, ncbPercent: 0,
      netPremium: 100, gst: 18, totalPremium: 118, internalNotes: 'Checked', customerPayMode: 'Cash',
    };
    ticket.documents = [{ id: 'doc-1', type: 'PolicyCopy', fileName: 'policy.pdf', fileUrl: '', fileSizeBytes: 100, uploadedAt: '2026-12-22' }];
    await service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.SuperAdmin));
    expect(ticket.status).toBe('Closed');
    expect(ticket.policy.expiryDate).toBe('2099-01-01');
  });

  it('records insurance as paid when the collection is ticked, and undoes it with the tick', async () => {
    ticket.ticketType = 'Insurance';
    ticket.payment = { amount: 0, paymentStatus: 'Pending', collectedAmount: 118 };
    ticket.newPolicy = { totalPremium: 118, customerPayMode: 'UPI' };
    await service.updatePayment(ticket.id, { collected: true }, user(Role.Employee));
    expect(ticket.payment).toMatchObject({ collected: true, paymentStatus: 'Paid', paymentMode: 'UPI', paidAt: expect.any(String) });
    await service.updatePayment(ticket.id, { collected: false, reason: 'By mistake' }, user(Role.Employee));
    expect(ticket.payment.paymentStatus).toBe('Pending');
    // Money that came in online stays recorded.
    ticket.payment = { amount: 118, paymentStatus: 'Paid', transactionId: 'pay_1', collected: true };
    await service.updatePayment(ticket.id, { collected: false, reason: 'By mistake' }, user(Role.Employee));
    expect(ticket.payment.paymentStatus).toBe('Paid');
  });

  it('closes insurance ticked before this rule, without a separate Paid record', async () => {
    ticket.ticketType = 'Insurance';
    ticket.payment = { amount: 0, paymentStatus: 'Pending', collected: true, collectedAmount: 118 };
    ticket.newPolicy = {
      insurer: 'Test Insurer', policyNumber: 'P1', coverType: 'Third Party', startDate: '2098-01-01', expiryDate: '2099-01-01', ncbPercent: 0,
      netPremium: 100, gst: 18, totalPremium: 118, internalNotes: 'Checked', customerPayMode: 'Cash',
    };
    ticket.documents = [{ id: 'doc-1', type: 'PolicyCopy', fileName: 'policy.pdf', fileUrl: '', fileSizeBytes: 100, uploadedAt: '2026-12-22' }];
    await service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.SuperAdmin));
    expect(ticket).toMatchObject({ status: 'Closed', payment: { paymentStatus: 'Paid', paymentMode: 'Cash' } });
  });

  it('blocks closing until total less cashback has been collected', async () => {
    ticket.payment = { amount: 10000, paymentStatus: 'Paid', collected: true, cashbackAmount: 500, collectedAmount: 6000 };
    await expect(service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.Admin), cashback)).rejects.toThrow(/3,500 remaining/);
    await service.updatePayment(ticket.id, { collectedAmount: 9500 }, user(Role.Employee));
    await service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.Admin), cashback);
    expect(ticket.status).toBe('Closed');
  });

  it('blocks resolving until the whole amount has been collected', async () => {
    ticket.ticketType = 'Insurance';
    ticket.payment = { amount: 0, paymentStatus: 'Pending', collectedAmount: 6000 };
    ticket.newPolicy = { totalPremium: 10000, hasCashback: true, cashbackAmount: 500, expiryDate: '2099-01-01' };
    const resolve = () => service.updateStatus(ticket.id, 'Resolved', 'Done', user(Role.SuperAdmin));
    await expect(resolve()).rejects.toThrow(/3,500 remaining.*before resolving/);
    ticket.payment.collectedAmount = 9500;
    await expect(resolve()).rejects.toThrow(/Payment collected/);
    await expect(service.create({ ticketType: 'CCSwipe', status: 'Resolved', payment: { amount: 100 } }, user(Role.Admin))).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
    ticket.payment.collected = true;
    await resolve();
    expect(ticket.status).toBe('Resolved');
  });

  it('takes the insurance total and cashback from the issued policy', async () => {
    ticket.ticketType = 'Insurance';
    ticket.payment = { amount: 0, paymentStatus: 'Paid', collected: true, collectedAmount: 9000 };
    ticket.newPolicy = { totalPremium: 10000, hasCashback: true, cashbackAmount: 500 };
    await expect(service.updateStatus(ticket.id, 'Closed', 'Checked', user(Role.Admin))).rejects.toThrow(/500 remaining/);
  });

  it('saves quotations with the customer copy only, not an internal PDF', async () => {
    jest.useRealTimers();
    ticket.ticketType = 'Insurance';
    await service.saveQuotationComparison(ticket.id, { ccGvw: '149', rows: [{ insurer: 'Digit', policyType: 'Third Party', tpPremium: 714, tpCommissionPct: 12 }] }, user(Role.Employee));
    expect(ticket.documents.map((d) => d.type)).toEqual(['QuotationCustomer']);
    expect(putObject).toHaveBeenCalledTimes(1);
    expect(ticket.quotationComparison).toMatchObject({ rows: [{ policyAmount: 843, commission: 86 }] });
  });

  it('rejects amounts that are not non-negative numbers', async () => {
    for (const collectedAmount of ['100', -1, null, NaN]) {
      await expect(service.updatePayment(ticket.id, { collectedAmount }, user(Role.Employee))).rejects.toThrow(BadRequestException);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it('still allows employees to resolve work and admins to close daily activities without payment', async () => {
    ticket.ticketType = 'DailyActivity';
    await service.updateStatus(ticket.id, 'Resolved', undefined, user(Role.Employee));
    expect(ticket.status).toBe('Resolved');
    await service.updateStatus(ticket.id, 'Closed', undefined, user(Role.Admin));
    expect(ticket.status).toBe('Closed');
  });
});
