import { describeAmount, diffNamedAmounts } from '../src/activity/amount-log';
import { ActivityService } from '../src/activity/activity.service';
import { BusinessService } from '../src/business/business.service';
import { PettyCashService } from '../src/petty-cash/petty-cash.service';
import { intimationAmounts, quoteAmounts, ticketAmounts } from '../src/solutions/ticket-amounts';
import { calcQuote } from '../src/solutions/quotation-comparison';
import { Role } from '../src/common/roles';

const said = (c: Parameters<typeof describeAmount>[0][]) => c.map(describeAmount);

describe('new policy cashback and referral commission', () => {
  const base = { hasCashback: true, cashbackAmount: 500, isReferral: true, referralCommission: 200 };
  it('says what was entered, changed and removed', () => {
    expect(said(ticketAmounts('newPolicy', null, base))).toEqual(['entered Customer cashback: ₹500', 'entered Referral commission: ₹200']);
    expect(said(ticketAmounts('newPolicy', base, { ...base, cashbackAmount: 1500, referralCommission: 250 })))
      .toEqual(['changed Customer cashback from ₹500 to ₹1,500', 'changed Referral commission from ₹200 to ₹250']);
    expect(said(ticketAmounts('newPolicy', base, { ...base, hasCashback: false, isReferral: false })))
      .toEqual(['removed Customer cashback (was ₹500)', 'removed Referral commission (was ₹200)']);
  });
  it('is silent when no amount changed', () => {
    expect(ticketAmounts('newPolicy', base, { ...base, policyNumber: 'X' })).toEqual([]);
    expect(ticketAmounts('payment', { amount: 0 }, { amount: 0, collectedAmount: 10 })).toEqual([]);
  });
});

it('finds amounts in free-form data by name, and leaves other numbers alone', () => {
  expect(said(diffNamedAmounts({ totalPremium: 1000, tenureMonths: 12, reminderDays: 3 }, { totalPremium: '1200.5', tenureMonths: 24, reminderDays: 5, commissionPercent: 10 })))
    .toEqual(['changed Total premium from ₹1,000 to ₹1,200.5', 'entered Commission percent: 10%']);
});

it('compares quotes insurer by insurer, never naming our margin', () => {
  const row = (insurer: string, more = {}) => calcQuote({ insurer, odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50, ...more });
  const out = said(quoteAmounts({ rows: [row('Digit'), row('Acko')] }, { rows: [row('Digit', { customOffer: 200 }), row('Zuno')] }));
  expect(out).toEqual([
    'changed Digit quote: Customer discount from ₹300 to ₹200', 'changed Digit quote: Customer pays from ₹2,060 to ₹2,160',
    'entered Zuno quote: total premium ₹2,360, commission ₹1,000, customer discount ₹300, customer pays ₹2,060',
    'removed Acko quote (was total premium ₹2,360, commission ₹1,000, customer discount ₹300, customer pays ₹2,060)',
  ]);
  expect(out.join()).not.toMatch(/margin/i);
});

it('logs each Premium Intimation line', () => {
  const doc = (ncb: number) => ({ odRows: [{ label: 'NCB', amount: ncb }], tpRows: [], gstPercent: 18, odTotal: 0, tpTotal: 0, netPremium: 0, gstAmount: 0, totalPayable: 1000 + ncb });
  expect(said(intimationAmounts(doc(-100), doc(-200)))).toEqual([
    'changed Premium Intimation: OD NCB from -₹100 to -₹200', 'changed Premium Intimation: Total payable from ₹900 to ₹800',
  ]);
});

const admin = { id: 'u1', name: 'Sam', roles: [Role.SuperAdmin], permissions: [] };

it('writes one feed entry with the old and new amounts', async () => {
  const save = jest.fn();
  const activity = new ActivityService({ create: (x: unknown) => x, save } as never, {} as never, {} as never);
  await activity.logAmounts(admin, { module: 'tickets', entityLabel: 'T-1' }, []);
  expect(save).not.toHaveBeenCalled();
  await activity.logAmounts(admin, { module: 'tickets', entityLabel: 'T-1' }, [{ field: 'Customer cashback', from: '₹500', to: '₹300' }]);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    actorName: 'Sam', action: 'tickets.amount_changed', summary: 'T-1: changed Customer cashback from ₹500 to ₹300',
    metadata: { amounts: [{ field: 'Customer cashback', from: '₹500', to: '₹300' }] },
  }));
});

it('logs a petty cash edit and delete', async () => {
  const entry = { id: 'p1', entryDate: '2026-12-26', type: 'OUT', amount: 100, category: 'Tea', employeeId: 'e1', employeeName: 'Eve', createdById: 'u1' };
  const qb = { where: () => qb, addSelect: () => qb, getOne: async () => ({ ...entry }) } as Record<string, unknown>;
  const logAmounts = jest.fn();
  const svc = new PettyCashService({ createQueryBuilder: () => qb, save: async (e: unknown) => e, delete: async () => undefined } as never, { remove: async () => undefined } as never, {} as never, { logAmounts } as never);
  await svc.update(admin as never, 'p1', { amount: 150 });
  expect(logAmounts.mock.calls[0][2]).toEqual([{ field: 'Amount', from: '₹100', to: '₹150' }]);
  await svc.delete(admin as never, 'p1');
  expect(logAmounts.mock.calls[1][2]).toContainEqual({ field: 'Amount', from: '₹100', to: null });
});

it('logs a business record, without tying a salary to the record others can open', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  let salary = '20000';
  const db = { query: async (sql: string) => { if (sql.startsWith('UPDATE')) { salary = '25000'; return [[{ id }], 1]; } return [{ id, name: 'Eve', salary }]; } };
  const logAmounts = jest.fn();
  await new BusinessService(db as never, { logAmounts } as never).update('hr_employees', id, { salary: 25000 }, admin);
  expect(logAmounts.mock.calls[0][1]).toMatchObject({ module: 'business', entityId: undefined });
  expect(logAmounts.mock.calls[0][2]).toEqual([{ field: 'Salary', from: '₹20,000', to: '₹25,000' }]);
});

it('names the booking place when a company is quoted through several, and follows one that only moved', () => {
  const row = (partner: string, policyAmount: number) => ({ insurer: 'ICICI Lombard', policyType: 'Comprehensive', partner, policyAmount });
  const [pb, own] = [row('PB Partners Offline', 1000), row('Own Portal', 1200)];
  expect(quoteAmounts({ rows: [pb] }, { rows: [own, pb] })).toEqual([{ field: 'ICICI Lombard via Own Portal quote', from: null, to: 'total premium ₹1,200' }]);
  expect(quoteAmounts({ rows: [pb, own] }, { rows: [pb, row('Own Portal', 1300)] })).toEqual([{ field: 'ICICI Lombard via Own Portal quote: Total premium', from: '₹1,200', to: '₹1,300' }]);
  expect(quoteAmounts({ rows: [pb] }, { rows: [row('Own Portal', 1100)] })).toEqual([{ field: 'ICICI Lombard quote: Total premium', from: '₹1,000', to: '₹1,100' }]);
});
