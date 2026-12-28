import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { SlabTable } from '../src/components/AskusCommissionSlab';
import { referralCommission } from '../src/lib/quotes';

afterEach(cleanup);

it('pays the partner 40% of our half, and nothing up to 100', () => {
  const at = [0, 50, 100, 101, 150, 500, 1000, 2500, 4000, 4500, 5000, 5001, 50000];
  expect(at.map(referralCommission)).toEqual([0, 0, 0, 20, 30, 100, 200, 500, 800, 900, 1000, 1000, 1000]);
});

it('shows our own leads and referred customers as two slabs', () => {
  render(<SlabTable full />);
  const rowsOf = (name: RegExp) => within(screen.getByRole('table', { name })).getAllByRole('row').map((r) => [...r.querySelectorAll('th,td')].map((c) => c.textContent));
  const own = rowsOf(/Own employee/);
  expect(own[0]).toEqual(['Total commission (after TDS)', 'Askus commission (40%)', 'Customer discount (60%)']);
  expect(own[1]).toEqual(['₹50', '₹50', '₹0']);
  expect(own.slice(2, 4)).toEqual([['₹100', '₹50', '₹50'], ['₹150', '₹60', '₹90']]);
  expect(own).toContainEqual(['₹1,000', '₹400', '₹600']);
  expect(own.slice(-2)).toEqual([['₹5,000', '₹2,000', '₹3,000'], ['Above ₹5,000', '₹2,000 (capped)', 'The rest']]);
  const referred = rowsOf(/With referral/);
  expect(referred[0]).toEqual(['Total commission (after TDS)', 'Askus commission (50%)', 'Customer discount (50%)', 'Referral commission (40% of Askus)', 'Askus final (60%)']);
  expect(referred[1]).toEqual(['₹50', '₹50', '₹0', '₹0', '₹50']);
  expect(referred.slice(2, 4)).toEqual([['₹100', '₹50', '₹50', '₹0', '₹50'], ['₹150', '₹75', '₹75', '₹30', '₹45']]);
  expect(referred).toContainEqual(['₹1,000', '₹500', '₹500', '₹200', '₹300']);
  expect(referred.slice(-2)).toEqual([['₹5,000', '₹2,500', '₹2,500', '₹1,000', '₹1,500'], ['Above ₹5,000', '₹2,500 (capped)', 'The rest', '₹1,000 (capped)', '₹1,500 (capped)']]);
});
