import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { SlabTable } from '../src/components/AskusCommissionSlab';
import { referralCommission } from '../src/lib/quotes';

afterEach(cleanup);

it('pays the referral by slab, each band including its upper figure, up to 1,000', () => {
  const slab: [number, number][] = [[0, 0], [50, 0], [51, 26], [80, 40], [100, 50], [300, 50], [301, 100], [500, 100], [501, 200], [750, 200], [751, 300], [1000, 300], [1001, 400], [1500, 400], [1501, 500], [2000, 500],
    [2001, 600], [2500, 600], [2501, 700], [3000, 700], [3001, 800], [4000, 900], [4001, 1000], [4500, 1000], [50000, 1000]];
  for (const [commission, referral] of slab) expect([commission, referralCommission(commission)]).toEqual([commission, referral]);
});

it('shows our own leads and referred customers as two slabs', () => {
  render(<SlabTable full />);
  const rowsOf = (name: RegExp) => within(screen.getByRole('table', { name })).getAllByRole('row').map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent));
  const own = rowsOf(/Own employee/);
  expect(own[0]).toEqual(['Total commission (after TDS)', 'Askus commission (40%)', 'Customer discount (60%)']);
  expect(own[1]).toEqual(['₹50', '₹50', '₹0']);
  expect(own).toContainEqual(['₹1,000', '₹400', '₹600']);
  expect(own.slice(-2)).toEqual([['₹5,000', '₹2,000', '₹3,000'], ['Above ₹5,000', '₹2,000 (capped)', 'The rest']]);
  const referred = rowsOf(/With referral/);
  expect(referred[0]).toEqual(['Total commission (after TDS)', 'Askus commission (50%)', 'Customer discount (50%)', 'Referral commission', 'Askus final']);
  expect(referred[1]).toEqual(['₹50', '₹50', '₹0', '₹0', '₹50']);
  expect(referred).toContainEqual(['₹1,000', '₹500', '₹500', '₹300', '₹200']);
  expect(referred.slice(-3)).toEqual([['₹4,000', '₹2,000', '₹2,000', '₹900', '₹1,100'], ['₹4,500', '₹2,000', '₹2,500', '₹1,000', '₹1,000'], ['Above ₹4,500', '₹2,000 (capped)', 'The rest', '₹1,000 (capped)', '₹1,000']]);
});
