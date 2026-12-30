import { periodOf } from '../src/solutions/period';
import { referralCommission } from '../src/solutions/quotation-comparison';
import { summariseReferrals } from '../src/solutions/referral-commissions';

const ticket = (id: string, over: object = {}) => ({
  id, ticketNumber: id, ticketType: 'Insurance', status: 'Open', customerName: 'C', vehicleRegNo: 'TN38', createdAt: new Date(), referredById: 'p1', referredByName: 'Pal', newPolicy: null, cashback: null, ...over,
}) as never;
const all = [
  ticket('paid', { newPolicy: { referralCommission: 300, referralPaidOn: '2026-12-20', referralMode: 'UPI', referralReference: 'U1' } }),
  ticket('entered', { newPolicy: { referralCommission: 400 } }),
  ticket('slab', { newPolicy: { totalCommission: 1000 } }),
  ticket('empty'),
  ticket('tooSmall', { newPolicy: { totalCommission: 50 } }),
  ticket('loan', { ticketType: 'Loans', status: 'Closed', referredById: 'p2', referredByName: 'Bala', cashback: { partnerAmount: 700, partnerPayment: { mode: 'Cash', reference: 'Cash', paidOn: '2026-11-02' } } }),
  ticket('nothing', { ticketType: 'Loans', status: 'Closed', cashback: { partnerAmount: 0, partnerPayment: null } }),
  ticket('inPolicy', { referredById: null, referredByName: null, newPolicy: { isReferral: true, referralPartnerId: 'p2', referralPartnerName: 'Bala', referralCommission: 50 } }),
  ticket('direct', { referredById: null, newPolicy: { referralCommission: 50 } }),
];

it('adds up what each partner was paid and is still owed', () => {
  const r = summariseReferrals(all);
  expect(r).toMatchObject({ total: 1650, paid: 1000, pending: 650 });
  expect(r.partners.map((p) => [p.name, p.paid, p.pending, p.items.map((i) => i.ticketId)])).toEqual([
    ['Pal', 300, 600, ['paid', 'entered', 'slab', 'empty']], ['Bala', 700, 50, ['loan', 'inPolicy']],
  ]);
  expect(r.partners[0].items.map((i) => [i.amount, i.estimated, i.paid])).toEqual([[300, false, true], [400, false, false], [200, true, false], [null, false, false]]);
});
it('counts only that month as paid, and keeps everything still pending', () => {
  expect(summariseReferrals(all, { period: periodOf('2026-12') })).toMatchObject({ paid: 300, pending: 650 });
});
it('never promises a partner an amount nobody has entered', () => {
  expect(summariseReferrals(all, { estimates: false }).partners[0].items[2]).toMatchObject({ amount: null, estimated: false });
});
it('uses the same slab as the web app', () => {
  expect([0, 50, 100, 101, 150, 500, 1000, 2500, 4000, 4001, 50000].map(referralCommission)).toEqual([0, 0, 0, 20, 30, 100, 200, 500, 800, 800, 1000]);
});
it('counts a share kept back from the payment as paid on the day the work was finished', () => {
  const kept = { referralCommission: 300, referralGiven: 'discount' };
  const list = [ticket('open', { newPolicy: kept }), ticket('done', { status: 'Resolved', resolvedAt: new Date('2026-12-30T12:00:00+05:30'), newPolicy: kept })];
  expect(summariseReferrals(list)).toMatchObject({ paid: 300, pending: 300 });
  expect(summariseReferrals(list, { period: periodOf('2026-12') })).toMatchObject({ paid: 300 });
  expect(summariseReferrals(list, { period: periodOf('2026-11') })).toMatchObject({ paid: 0, pending: 300 });
});
