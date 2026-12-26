import { calcQuote, marginProblem, ourMargin, QuoteRow } from '../src/solutions/quotation-comparison';
import { customerQuotation } from '../src/solutions/quotation-link';

const row: QuoteRow = { insurer: 'Digit', odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50 };

it('works the discount out unless staff say otherwise', () => {
  expect(calcQuote(row)).toMatchObject({ commission: 1000, margin: 700, offer: 300, policyAmount: 2360, payable: 2060 });
});

it('gives no discount when the offer is switched off, even with an amount typed in', () => {
  expect(calcQuote({ ...row, noOffer: true, customOffer: 200 })).toMatchObject({ margin: 1000, offer: 0, payable: 2360 });
});

it('uses the typed discount, and the margin is the rest of the commission', () => {
  const once = calcQuote({ ...row, customOffer: 200 });
  expect(once).toMatchObject({ margin: 800, offer: 200, payable: 2160 });
  expect(calcQuote(once)).toEqual(once);
  expect(calcQuote({ ...row, customOffer: 0 })).toMatchObject({ margin: 1000, offer: 0, payable: 2360 });
});

it('refuses a discount above the commission', () => {
  expect(marginProblem({ ...row, customOffer: 1001 })).toMatch(/more than the total commission/);
  expect(marginProblem({ ...row, customOffer: 1000 })).toBeNull();
  expect(marginProblem({ ...row, customOffer: 1001, noOffer: true })).toBeNull();
});

it('applies to an older quote typed by hand', () => {
  expect(calcQuote({ insurer: 'Digit', policyAmount: 2000, offer: 200, payable: 1800, noOffer: true })).toMatchObject({ offer: 0, payable: 2000 });
});

it('never tells the customer how the discount was decided', () => {
  const q = customerQuotation({ customerName: 'A', vehicleRegNo: '', makeModel: '' }, { rows: [calcQuote({ ...row, customOffer: 200 })] });
  expect(q.rows[0]).toMatchObject({ offer: 200, payable: 2160 });
  expect(q.rows[0]).not.toHaveProperty('customOffer');
  expect(q.rows[0]).not.toHaveProperty('noOffer');
});

it('keeps a commission up to 150 for us, then 70%, at most 4,000, and gives the customer the rest', () => {
  expect([0, 40, 150, 151, 200, 500, 1000, 5000, 5700, 5750, 9000].map(ourMargin)).toEqual([0, 40, 150, 106, 140, 350, 700, 3500, 3990, 4000, 4000]);
});
