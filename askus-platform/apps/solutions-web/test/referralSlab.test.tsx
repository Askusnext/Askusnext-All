import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SlabTable } from '../src/components/AskusCommissionSlab';
import { referralCommission } from '../src/lib/quotes';

afterEach(cleanup);

it('pays the referral by slab, each band including its upper figure, up to 2,000', () => {
  const slab: [number, number][] = [[0, 0], [50, 50], [300, 50], [301, 100], [500, 100], [501, 200], [750, 200], [751, 300], [1000, 300], [1001, 400], [1500, 400], [1501, 500], [2000, 500],
    [2001, 600], [2500, 600], [2501, 700], [3000, 700], [3001, 800], [9000, 1900], [9001, 2000], [9500, 2000], [50000, 2000]];
  for (const [commission, referral] of slab) expect([commission, referralCommission(commission)]).toEqual([commission, referral]);
});

it('shows it as the last column, on to where it stops growing', () => {
  render(<SlabTable full />);
  expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Total commission (after TDS)', 'Askus commission', 'Customer discount', 'Referral commission']);
  const rows = screen.getAllByRole('row').map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent));
  expect(rows).toContainEqual(['₹1,000', '₹700', '₹300', '₹300']);
  expect(rows).toContainEqual(['₹5,000', '₹2,000', '₹3,000', '₹1,100']);
  expect(rows.slice(-2)).toEqual([['₹9,500', '₹2,000', '₹7,500', '₹2,000'], ['Above ₹9,500', '₹2,000 (capped)', 'The rest', '₹2,000 (capped)']]);
});
