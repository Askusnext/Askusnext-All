import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NEW_INDIA_GRID } from '../src/lib/commissionGrids';
import { GENERAL_INSURERS } from '../src/lib/insurers';
import GridDetailsPage from '../src/views/GridDetailsPage';
import { rowMatches } from '../src/views/OpenGridPage';

vi.mock('../src/components/InsuranceCoverFields', () => ({ VEHICLE_TYPES: [] }));
afterEach(cleanup);
const rows = (id: string) => NEW_INDIA_GRID.find((s) => s.id === id)!.rows;
const rate = (id: string, group: string, label: string) => rows(id).find((r) => r.group.startsWith(group) && r.label === label)?.rate;

it('carries the Q3 sheet: commission and incentive added up', () => {
  expect(rate('goods', 'Package', '7,500 to 30,000 kg')).toBe('OD 14% · TP 6.5%');
  expect(rate('goods', 'Package', 'Above 30,000 kg')).toBe('OD 10% · TP 2.5%');
  expect(rate('passenger', 'Taxi', 'Package policy')).toBe('OD 25% · TP 12.5%');
  expect(rate('passenger', '3-wheeler', 'Package policy')).toBe('OD 15% · TP 2.5%');
  expect(rate('other-motor', 'Agricultural', 'Package policy')).toBe('OD 45% · TP 32.5%');
  expect(rate('other-motor', 'Trailers', 'Liability only')).toBe('TP 7.5%');
});

it('is found for a vehicle by its age and cover', () => {
  expect(GENERAL_INSURERS).toContain('New India Assurance');
  const found = (id: string, age: number, cover: string) => rows(id).filter((r) => rowMatches(r, age, cover)).map((r) => r.rate);
  expect(found('car', 0.5, 'Comprehensive')).toEqual(['OD 25% · TP 15%']);
  expect(found('car', 6, 'Zero Depreciation')).toEqual(['OD 20% · TP 15%']);
  expect(found('car', 12, 'Comprehensive')).toEqual(['OD 20% · TP 12.5%']);
  expect(found('car', 12, 'Standalone OD')).toEqual(['OD 5%']);
  expect(found('two-wheeler', 4, 'Third Party')).toEqual(['TP 5%']);
});

it('shows New India in Grid Details', () => {
  render(<GridDetailsPage />);
  fireEvent.click(screen.getByText('New India Assurance'));
  expect(screen.getByText(/Q3 2026-27 Motor Commission/)).toBeTruthy();
  fireEvent.click(screen.getByText('Passenger vehicles'));
  expect(screen.getByText('₹1,000 per policy')).toBeTruthy();
});
