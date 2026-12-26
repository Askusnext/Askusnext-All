import { PARTNER_EARNINGS, partnerEarningsPdf } from '../src/solutions/partner-earnings';

it('offers each vehicle its bonus, without telling how it is worked out', () => {
  expect(PARTNER_EARNINGS.vehicles.map((v) => [v.name, v.upTo])).toEqual([['Two-wheeler', 300], ['Car (own board)', 500], ['Taxi', 2000]]);
  // "Referral Commission" is only the name of the page in their account.
  expect(JSON.stringify(PARTNER_EARNINGS).replace('Referral Commission', '')).not.toMatch(/commission|margin|%/i);
});
it('fits on one page', async () => {
  const pdf = await partnerEarningsPdf();
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
});
