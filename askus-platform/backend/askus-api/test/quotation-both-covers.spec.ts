/** The customer's PDF with Third Party and package quotes together: one file, and every quote keeps its own payment link. */
import { renderQuotationPdf, withQuoteCalculations } from '../src/solutions/quotation-comparison';
import { quoteSections } from '../src/solutions/quote-sections';

const rows = [
  { insurer: 'Acko', policyType: 'Zero Depreciation', odPremium: 1000, tpPremium: 714, paymentLink: 'https://pay.example.com/package' },
  { insurer: 'Acko', policyType: 'Third Party', tpPremium: 714, paymentLink: 'https://pay.example.com/tp' },
];
const ctx = { customerName: 'Test', vehicleRegNo: 'TN01AA0001', makeModel: 'Bike' };
const web = 'https://example.com/q/T';
const pdf = async (gateway: boolean) =>
  (await renderQuotationPdf(ctx, withQuoteCalculations({ rows }), { webUrl: web, gateway })).toString('latin1');

it('lists Third Party first and keeps each quote at its saved place', () => {
  expect(quoteSections(rows).map((s) => [s.title, s.rows.map((x) => x.i)])).toEqual([['Third Party policy', [1]], ['Package policy (own damage + third party)', [0]]]);
  expect(quoteSections([rows[1]])).toEqual([{ title: null, rows: [{ r: rows[1], i: 0 }] }]);
});

it("carries both companies' own payment links", async () => {
  const s = await pdf(false);
  expect(s).toContain('https://pay.example.com/package');
  expect(s).toContain('https://pay.example.com/tp');
});

it('sends each Pay button to its own quote when Askus takes the payment online', async () => {
  const s = await pdf(true);
  expect(s).toContain(`${web}?open=0`);
  expect(s).toContain(`${web}?open=1`);
  expect(s).not.toContain('pay.example.com');
});

it('keeps four quotes on one page, and takes another for a long list', async () => {
  const pages = async (n: number) =>
    ((await renderQuotationPdf(ctx, withQuoteCalculations({ rows: Array.from({ length: n }, () => rows[0]) }), { webUrl: web, gateway: true })).toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;
  expect(await pages(4)).toBe(1);
  expect(await pages(9)).toBeGreaterThan(1);
});

it('leaves the Pay links out once the customer has paid', async () => {
  const s = (await renderQuotationPdf(ctx, withQuoteCalculations({ rows }), { webUrl: web, paid: true })).toString('latin1');
  expect(s).not.toContain('pay.example.com');
});
