import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SlabTable } from '../src/components/AskusCommissionSlab';
import { referralCommission } from '../src/lib/quotes';

afterEach(cleanup);

it('pays the referral by slab, each band including its upper figure, up to 2,000', () => {
  const slab: [number, number][] = [[0, 0], [50, 0], [51, 50], [300, 50], [301, 100], [500, 100], [501, 200], [750, 200], [751, 300], [1000, 300], [1001, 400], [1500, 400], [1501, 500], [2000, 500],
    [2001, 600], [2500, 600], [2501, 700], [3000, 700], [3001, 800], [9000, 1900], [9001, 2000], [9500, 2000], [50000, 2000]];
  for (const [commission, referral] of slab) expect([commission, referralCommission(commission)]).toEqual([commission, referral]);
});

it('shows it beside what is left for Askus, on to where it stops growing', () => {
  render(<SlabTable full />);
  expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Total commission (after TDS)', 'Askus commission', 'Customer discount', 'Referral commission', 'Askus final (no referral)', 'Askus final (after referral)']);
  const rows = screen.getAllByRole('row').map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent));
  expect(rows).toContainEqual(['₹1,000', '₹700', '₹300', '₹300', '₹700', '₹400']);
  expect(rows).toContainEqual(['₹5,000', '₹3,500', '₹1,500', '₹1,100', '₹3,500', '₹2,400']);
  expect(rows).toContainEqual(['₹50', '₹50', '₹0', '₹0', '₹50', '₹50']);
  expect(rows).toContainEqual(['₹150', '₹150', '₹0', '₹50', '₹150', '₹100']);
  expect(rows).toContainEqual(['₹200', '₹140', '₹60', '₹50', '₹140', '₹90']);
  expect(rows.slice(-2)).toEqual([['₹9,500', '₹4,000', '₹5,500', '₹2,000', '₹4,000', '₹2,000'], ['Above ₹9,500', '₹4,000 (capped)', 'The rest', '₹2,000 (capped)', '₹4,000 (capped)', '₹2,000']]);
});
