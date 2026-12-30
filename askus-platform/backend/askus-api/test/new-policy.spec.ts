import { paymentBalance } from '../src/solutions/payment-balance';
import { requireCashback } from '../src/solutions/cashback';
import { BadRequestException } from '@nestjs/common';
import { assertPolicyDetails, cashbackFromNewPolicy, policyProblems, missingNewPolicy as missing, parseNewPolicy, withReferral } from '../src/solutions/new-policy';

const full = {
  insurer: 'IFFCO Tokio', policyNumber: 'P1', coverType: 'Comprehensive', startDate: '2026-12-20', expiryDate: '2027-12-19',
  idv: 500000, ncbPercent: 20, netPremium: 10000, gst: 1800, totalPremium: 11800, internalNotes: 'Policy copy checked', customerPayMode: 'Cash',
};

const copy = [{ type: 'PolicyCopy' }];
const missingNewPolicy = (p: Parameters<typeof missing>[0], docs: { type: string }[] = copy) => missing(p, docs);

describe('details that cannot be right', () => {
  const problems = (more: object, previous?: string) => policyProblems({ ...full, ...more }, '2026-12-27', previous).map((x) => x.text);
  it('accepts good ones, with a rupee of rounding', () => {
    expect(problems({}, '2026-12-19')).toEqual([]);
    expect(problems({ netPremium: 714, gst: 129, totalPremium: 842 })).toEqual([]);
    expect(problems({ expiryDate: '2029-12-19' })).toEqual([]);
  });
  it.each([
    [{ totalPremium: 5000 }, 'add up to ₹11,800, not ₹5,000'], [{ ncbPercent: 37 }, 'not 37%'], [{ expiryDate: '2026-12-21' }, 'too short'],
    [{ expiryDate: '2099-12-19' }, 'longer than 5 years'], [{ cashbackPaidOn: '2099-01-01' }, 'cashback was paid cannot be in the future'],
    [{ referralPaidOn: '2099-01-01' }, 'referral commission was paid cannot be in the future'],
    [{ staffRepaidOn: '2099-01-01' }, 'customer paid the employee cannot be in the future'],
  ])('refuses %j', (more, text) => expect(problems(more)[0]).toContain(text));
  it('refuses a start before the old policy ends, unless someone checked the policy copy', () => {
    expect(problems({}, '2026-12-30')).toEqual(['The new policy starts on 20/12/2026, but the old one runs until 30/12/2026. Check the policy copy: it should start on 31/12/2026.']);
    expect(problems({ overlapOk: true }, '2026-12-30')).toEqual([]);
  });
  it('lets older details stay until they are changed', () => {
    const old = { ...full, ncbPercent: 37 };
    expect(() => assertPolicyDetails({ ...old, policyNumber: 'P2' }, old, '2026-12-27')).not.toThrow();
    expect(() => assertPolicyDetails({ ...old, ncbPercent: 38 }, old, '2026-12-27')).toThrow('not 38%');
    expect(() => assertPolicyDetails(old, null, '2026-12-27')).toThrow('not 37%');
  });
});

describe('new policy details', () => {
  it('has nothing missing when every field is filled', () => {
    expect(missingNewPolicy(parseNewPolicy(full))).toEqual([]);
  });
  it('lists what is still empty, so closing can be refused', () => {
    expect(missingNewPolicy(null)).toContain('Policy number');
    expect(missingNewPolicy(parseNewPolicy({ ...full, policyNumber: '  ', gst: '' }))).toEqual(['Policy number', 'GST']);
  });
  it('needs internal notes, and ignores blank ones', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, internalNotes: '   ' }))).toEqual(['Internal notes']);
  });
  it('does not ask for an IDV on Third Party', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, coverType: 'Third Party', idv: undefined }))).toEqual([]);
    expect(missingNewPolicy(parseNewPolicy({ ...full, idv: undefined }))).toEqual(['IDV']);
  });
  it('accepts zero for NCB and refuses bad values', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, ncbPercent: 0 }))).toEqual([]);
    expect(() => parseNewPolicy({ ...full, netPremium: -1 })).toThrow(BadRequestException);
    expect(() => parseNewPolicy({ ...full, startDate: 'soon' })).toThrow(BadRequestException);
    expect(() => parseNewPolicy({ ...full, expiryDate: '2026-12-01' })).toThrow(BadRequestException);
  });

  it('keeps the total commission and the checklist tick, and needs neither for closing', () => {
    expect(parseNewPolicy({ ...full, totalCommission: '150' })).toMatchObject({ totalCommission: 150 });
    expect(missingNewPolicy(parseNewPolicy(full))).toEqual([]);
    expect(() => parseNewPolicy({ ...full, totalCommission: -1 })).toThrow('Total commission is not valid.');
  });

  it('needs the customer policy copy', () => {
    expect(missingNewPolicy(parseNewPolicy(full), [])).toEqual(['Customer policy copy']);
  });
  it('asks for the cashback details only when cashback was given; online payments need a link and a screenshot', () => {
    const online = parseNewPolicy({ ...full, totalCommission: 2000, hasCashback: true, cashbackGiven: 'sent', cashbackAmount: 500, cashbackMode: 'UPI', cashbackPaidOn: '2026-12-20' });
    expect(missingNewPolicy(online)).toEqual(['Cashback payment link / reference', 'Cashback payment screenshot']);
    expect(missingNewPolicy(parseNewPolicy({ ...online, cashbackReference: 'https://pay.example/1' }), [...copy, { type: 'CashbackProof' }])).toEqual([]);
    expect(missingNewPolicy(parseNewPolicy({ ...online, cashbackMode: 'Cash' }))).toEqual([]);
    // Taken off the payment: nothing was sent, so nothing is asked or kept about it.
    const discount = parseNewPolicy({ ...online, cashbackGiven: 'discount' });
    expect(discount).not.toHaveProperty('cashbackPaidOn');
    expect(missingNewPolicy(discount)).toEqual([]);
    expect(cashbackFromNewPolicy(discount)).toMatchObject({ customerAmount: 500, customerPayment: null });
    // Older details do not say which it was, and the commission has to be known.
    expect(missingNewPolicy(parseNewPolicy({ ...online, cashbackGiven: undefined, totalCommission: undefined }))).toEqual(['Total commission', 'How the cashback is given']);
    expect(missingNewPolicy(parseNewPolicy({ ...full, hasCashback: false }))).toEqual([]);
  });
  it('a referral needs the partner, the commission and how it was paid', () => {
    const r = parseNewPolicy({ ...full, totalCommission: 2000, isReferral: true });
    expect(missingNewPolicy(r)).toEqual(['Referral partner', 'Commission amount', 'Commission payment mode', 'Commission paid on']);
  });
  it('a referral commission kept back from the payment needs no payment details, and lowers what is to be collected', () => {
    const p = parseNewPolicy({ ...full, totalPremium: 6500.62, netPremium: 5509, gst: 991.62, totalCommission: 937, hasCashback: true, cashbackGiven: 'discount', cashbackAmount: 100,
      isReferral: true, referralPartnerId: '00000000-0000-4000-8000-000000000001', referralPartnerName: 'Prabhu', referralCommission: 300, referralGiven: 'discount', referralMode: 'Cash', referralPaidOn: '2026-12-20' })!;
    expect(p).not.toHaveProperty('referralPaidOn');
    expect(missingNewPolicy(p)).toEqual([]);
    expect(requireCashback(cashbackFromNewPolicy(p), 300, true, true)).toMatchObject({ customerAmount: 100, partnerAmount: 300, partnerPayment: null });
    expect(paymentBalance('Insurance', { collectedAmount: 6101 }, p)).toMatchObject({ netPayable: 6100.62, referral: 300, remaining: 0 });
    // Paid separately, or not said: the customer still owes it.
    for (const referralGiven of ['sent', undefined] as const) expect(paymentBalance('Insurance', { collectedAmount: 6101 }, { ...p, referralGiven })).toMatchObject({ netPayable: 6400.62, referral: 0, remaining: 299.62 });
    expect(missingNewPolicy({ ...p, referralGiven: 'sent' })).toEqual(['Commission payment mode', 'Commission paid on']);
  });
  it('does not accept a referral commission of zero', () => {
    const paid = { ...full, totalCommission: 2000, isReferral: true, referralPartnerId: '00000000-0000-4000-8000-000000000001', referralMode: 'Cash', referralPaidOn: '2026-12-20' };
    expect(missingNewPolicy(parseNewPolicy({ ...paid, referralCommission: 0 }))).toEqual(['Commission amount']);
    expect(missingNewPolicy(parseNewPolicy({ ...paid, referralCommission: 800 }))).toEqual([]);
    expect(parseNewPolicy({ ...paid, referralCommission: 1000 })).toMatchObject({ referralCommission: 1000 });
    expect(() => parseNewPolicy({ ...paid, referralCommission: 1001 })).toThrow('at most ₹1,000');
    // One saved before the limit may stay, but not be raised.
    expect(parseNewPolicy({ ...paid, referralCommission: 1500 }, 1500)).toMatchObject({ referralCommission: 1500 });
    expect(() => parseNewPolicy({ ...paid, referralCommission: 1600 }, 1500)).toThrow('at most ₹1,000');
    expect(() => requireCashback({ customerAmount: 0, partnerAmount: 1001, partnerName: 'Kumar' })).toThrow('at most ₹1,000');
  });
  it("asks for the commission when the work item has a referral these details do not mention", () => {
    const p = parseNewPolicy({ ...full, isReferral: false });
    expect(missingNewPolicy(withReferral(p, 'partner-1'))).toContain('Commission amount');
    expect(missingNewPolicy(withReferral(p, null))).toEqual([]);
  });
  it('closing takes the cashback and commission from these details', () => {
    const p = parseNewPolicy({ ...full, hasCashback: true, cashbackAmount: 500, cashbackMode: 'Cash', cashbackPaidOn: '2026-12-20',
      isReferral: true, referralPartnerName: 'Hari Priya D', referralCommission: 800, referralMode: 'UPI', referralReference: 'UTR1', referralPaidOn: '2026-12-20' });
    expect(cashbackFromNewPolicy(p)).toMatchObject({
      customerAmount: 500, partnerAmount: 800, partnerName: 'Hari Priya D',
      customerPayment: { mode: 'Cash', reference: 'Cash' }, partnerPayment: { mode: 'UPI', reference: 'UTR1' },
    });
    expect(cashbackFromNewPolicy(parseNewPolicy(full))).toMatchObject({ customerAmount: 0, partnerAmount: 0, customerPayment: null, partnerPayment: null });
  });
  it('asks how the customer paid, and only that', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, customerPayMode: undefined }))).toEqual(['Customer payment method']);
    expect(missingNewPolicy(parseNewPolicy({ ...full, customerPayMode: 'UPI' }))).toEqual([]);
    expect(() => parseNewPolicy({ ...full, customerPayMode: 'Barter' })).toThrow(BadRequestException);
  });
  it('an employee who paid for the customer: who, the money back, and its proof unless it was cash', () => {
    const id = '00000000-0000-4000-8000-000000000002';
    const by = (more: object) => parseNewPolicy({ ...full, paidByStaff: true, ...more });
    expect(missingNewPolicy(by({}))).toEqual(['Employee who paid', 'Money received from the customer']);
    expect(missingNewPolicy(by({ staffPayerId: id, staffRepaid: false }))).toEqual(['Money received from the customer']);
    expect(missingNewPolicy(by({ staffPayerId: id, staffRepaid: true }))).toEqual(['How the customer paid the employee']);
    const upi = by({ staffPayerId: id, staffRepaid: true, staffRepaidMode: 'UPI' });
    expect(missingNewPolicy(upi)).toEqual(['Date the customer paid the employee', 'Customer payment link / reference', 'Customer payment screenshot']);
    const sent = { staffPayerId: id, staffRepaid: true, staffRepaidMode: 'UPI', staffRepaidOn: '2026-12-20', staffRepaidReference: ' 672418095367 ' };
    expect(missingNewPolicy(by(sent), [...copy, { type: 'PaymentProof' }])).toEqual([]); // the UPI ID may be left empty
    expect(by({ ...sent, staffRepaidUpiId: ' mani@okaxis ' })).toMatchObject({ staffRepaidUpiId: 'mani@okaxis', staffRepaidReference: '672418095367' });
    expect(() => by({ ...sent, staffRepaidUpiId: 'mani' })).toThrow('UPI ID is not valid');
    // Only what goes with the way it was paid is kept, and nothing at all when no employee paid.
    expect(by({ ...sent, staffRepaidMode: 'NEFT', staffRepaidUpiId: 'mani@okaxis' })).not.toHaveProperty('staffRepaidUpiId');
    expect(by({ ...sent, staffRepaidMode: 'Cash' })).not.toHaveProperty('staffRepaidReference');
    expect(parseNewPolicy({ ...full, ...sent, paidByStaff: false })).toEqual({ ...parseNewPolicy(full), paidByStaff: false });
    expect(missingNewPolicy(by({ staffPayerId: id, staffRepaid: true, staffRepaidMode: 'Cash' }))).toEqual([]);
    expect(() => by({ staffRepaid: true, staffRepaidMode: 'Barter' })).toThrow(BadRequestException);
    expect(parseNewPolicy({ ...full, paidByStaff: false, staffPayerId: id, staffRepaid: true, staffPayerName: 'x' })).toEqual({ ...parseNewPolicy(full), paidByStaff: false });
  });
});

it('owes a partner nothing when the total commission is 100 or less', () => {
  const owed = (p: object) => missingNewPolicy({ isReferral: true, referralPartnerId: 'p', ...p }).filter((m) => m.startsWith('Commission'));
  expect(owed({ totalCommission: 100, referralCommission: 0 })).toEqual([]);
  expect(owed({ totalCommission: 101 })).toContain('Commission amount');
  expect(owed({ totalCommission: 100, referralCommission: 20 })).toContain('Commission payment mode');
  expect(owed({})).toContain('Commission amount');
});
