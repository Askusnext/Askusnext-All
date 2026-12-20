import { BadRequestException } from '@nestjs/common';
import { cashbackFromNewPolicy, missingNewPolicy as missing, parseNewPolicy } from '../src/solutions/new-policy';

const full = {
  insurer: 'IFFCO Tokio', policyNumber: 'P1', coverType: 'Comprehensive', startDate: '2026-12-20', expiryDate: '2027-12-19',
  idv: 500000, ncbPercent: 20, netPremium: 10000, gst: 1800, totalPremium: 11800, internalNotes: 'Policy copy checked', customerPayMode: 'Cash',
};

const copy = [{ type: 'PolicyCopy' }];
const missingNewPolicy = (p: Parameters<typeof missing>[0], docs: { type: string }[] = copy) => missing(p, docs);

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

  it('needs the customer policy copy', () => {
    expect(missingNewPolicy(parseNewPolicy(full), [])).toEqual(['Customer policy copy']);
  });
  it('asks for the cashback details only when cashback was given; online payments need a link and a screenshot', () => {
    const online = parseNewPolicy({ ...full, hasCashback: true, cashbackAmount: 500, cashbackMode: 'UPI', cashbackPaidOn: '2026-12-20' });
    expect(missingNewPolicy(online)).toEqual(['Cashback payment link / reference', 'Cashback payment screenshot']);
    expect(missingNewPolicy(parseNewPolicy({ ...online, cashbackReference: 'https://pay.example/1' }), [...copy, { type: 'CashbackProof' }])).toEqual([]);
    expect(missingNewPolicy(parseNewPolicy({ ...full, hasCashback: true, cashbackAmount: 500, cashbackMode: 'Cash', cashbackPaidOn: '2026-12-20' }))).toEqual([]);
    expect(missingNewPolicy(parseNewPolicy({ ...full, hasCashback: false }))).toEqual([]);
  });
  it('a referral needs the partner, the commission and how it was paid', () => {
    const r = parseNewPolicy({ ...full, isReferral: true });
    expect(missingNewPolicy(r)).toEqual(['Referral partner', 'Commission amount', 'Commission payment mode', 'Commission paid on']);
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
  it('asks how the customer paid; an online payment needs the transaction ID and a screenshot', () => {
    expect(missingNewPolicy(parseNewPolicy({ ...full, customerPayMode: undefined }))).toEqual(['Customer payment method']);
    const upi = parseNewPolicy({ ...full, customerPayMode: 'UPI' });
    expect(missingNewPolicy(upi)).toEqual(['Customer payment transaction ID / link', 'Customer payment screenshot']);
    expect(missingNewPolicy(parseNewPolicy({ ...upi, customerPayReference: 'UTR123' }), [...copy, { type: 'PaymentProof' }])).toEqual([]);
    expect(() => parseNewPolicy({ ...full, customerPayMode: 'Barter' })).toThrow(BadRequestException);
  });
});
