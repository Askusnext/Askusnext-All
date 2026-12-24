/** PB Partners activity points: the server must reach the same figures as the web app. */
import { calcQuote, QuoteRow } from '../src/solutions/quotation-comparison';

const row: QuoteRow = { insurer: 'New India', partner: 'PB Partners - Activity Points', odPremium: 1000, tpPremium: 1000, activityPoints: 100 };

it('pays 10 rupees a point less 2% TDS', () => {
  expect(calcQuote(row)).toMatchObject({ tdsPct: 2, tds: 20, commission: 980, margin: 422, offer: 558, policyAmount: 2360, payable: 1802 });
});
it('ignores a percentage left on a points quote', () => {
  expect(calcQuote({ ...row, odCommissionPct: 50 }).commission).toBe(980);
});
it('keeps ordinary PB Partners quotes on the percentage', () => {
  expect(calcQuote({ ...row, partner: 'PB Partners', activityPoints: undefined, odCommissionPct: 10 })).toMatchObject({ tds: 2, commission: 98 });
});
