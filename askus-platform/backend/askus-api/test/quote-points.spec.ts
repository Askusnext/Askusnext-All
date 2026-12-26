/** PB Partners activity points: the server must reach the same figures as the web app. */
import { calcQuote, hasDuplicateQuote, QuoteRow } from '../src/solutions/quotation-comparison';

const row: QuoteRow = { insurer: 'New India', partner: 'PB Partners - Activity Points', odPremium: 1000, tpPremium: 1000, activityPoints: 100 };

it('pays 10 rupees a point less 2% TDS', () => {
  expect(calcQuote(row)).toMatchObject({ tdsPct: 2, tds: 20, commission: 980, margin: 686, offer: 294, policyAmount: 2360, payable: 2066 });
});
it('ignores a percentage left on a points quote', () => {
  expect(calcQuote({ ...row, odCommissionPct: 50 }).commission).toBe(980);
});
it('keeps ordinary PB Partners quotes on the percentage', () => {
  expect(calcQuote({ ...row, partner: 'PB Partners Offline', activityPoints: undefined, odCommissionPct: 10 })).toMatchObject({ tds: 2, commission: 98 });
});

describe('one quote per company for each kind of cover', () => {
  const q = (insurer: string, policyType?: string) => ({ insurer, policyType });
  it('allows a company once as Third Party and once as a package policy', () => {
    expect(hasDuplicateQuote([q('Acko', 'Third Party'), q('Acko', 'Zero Depreciation')])).toBe(false);
  });
  it('allows a company once for each place it is booked through', () => {
    const via = (partner?: string) => ({ ...q('ICICI Lombard', 'Comprehensive'), partner });
    expect(hasDuplicateQuote([via('PB Partners - Activity Points'), via('Own Portal'), via('Other')])).toBe(false);
    expect(hasDuplicateQuote([via('Own Portal'), via(undefined)])).toBe(true); // blank is our own portal
    expect(hasDuplicateQuote([via('PB Partners'), via('pb partners offline')])).toBe(true);
  });
  it('refuses it twice in the same kind, whatever the spacing or case', () => {
    expect(hasDuplicateQuote([q('Acko', 'Third Party'), q(' ACKO ', 'Third Party')])).toBe(true);
    expect(hasDuplicateQuote([q('Acko', 'Comprehensive'), q('Acko', 'Zero Depreciation')])).toBe(true);
  });
});
