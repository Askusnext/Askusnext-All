import { calcQuote, marginProblem, ourMargin, quotePremium, QuoteRow, withQuoteCalculations } from '../src/solutions/quotation-comparison';
import { customerQuotation } from '../src/solutions/quotation-link';

const row: QuoteRow = { insurer: 'Digit', odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50 };

it('taxes a Goods Carrying commercial vehicle\'s basic TP at the lower GST rate; OD and TP add-ons stay at the usual one', () => {
  expect(quotePremium({ odPremium: 3367, tpPremium: 27361 })).toMatchObject({ gst: 5531 });
  expect(quotePremium({ odPremium: 3367, tpPremium: 27361 }, true)).toMatchObject({ gst: 1974, total: 32702 });
  expect(calcQuote(row, false, true)).toMatchObject({ policyAmount: 2230 });
  // Legal Liability to Paid Driver and NFPP Liability are loadings on top of the basic TP premium, not part of it.
  const gcv = { odPremium: 3367, tpPremium: 27361, addons: [{ label: 'Legal Liability to Paid Driver', amount: 100, side: 'TP' as const }, { label: 'NFPP Liability', amount: 75, side: 'TP' as const }] };
  expect(quotePremium(gcv, true)).toMatchObject({ gst: 1997, total: 32725 });
});

it('works the discount out unless staff say otherwise', () => {
  expect(calcQuote(row)).toMatchObject({ commission: 1000, margin: 400, offer: 600, policyAmount: 2360, payable: 1760 });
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

it('keeps a commission up to 50 for us, then 40% (half when referred), at most 2,000 (2,500 when referred), and gives the customer the rest', () => {
  const at = [0, 40, 50, 51, 100, 125, 150, 1000, 4000, 4500, 5000, 9000];
  expect(at.map((c) => ourMargin(c, false))).toEqual([0, 40, 50, 50, 50, 50, 60, 400, 1600, 1800, 2000, 2000]);
  expect(at.map((c) => ourMargin(c, true))).toEqual([0, 40, 50, 26, 50, 63, 75, 500, 2000, 2250, 2500, 2500]);
  expect(calcQuote(row, true)).toMatchObject({ margin: 500, offer: 500, payable: 1860 });
  expect(withQuoteCalculations({ rows: [row, row] }).rows.map((r) => r.offer)).toEqual([600, 600]);
  expect(withQuoteCalculations({ rows: [row, row] }, true).rows.map((r) => r.offer)).toEqual([500, 500]);
});
