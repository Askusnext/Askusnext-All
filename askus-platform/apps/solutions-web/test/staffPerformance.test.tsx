import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StaffPerformancePage from '../src/views/StaffPerformancePage';
import { staffReport } from './companyReport';

vi.mock('../src/api/api', () => ({ apiClient: { getStaffPerformance: vi.fn(async (m: string) => staffReport(m)) } }));
afterEach(cleanup);

it('shows each kind of person on their own tab, with targets only for Askus Partners', async () => {
  render(<MemoryRouter><StaffPerformancePage /></MemoryRouter>);
  fireEvent.click((await screen.findAllByText('Ravi')).at(-1)!);
  expect((await screen.findByRole('link', { name: 'TKT-0101' })).getAttribute('href')).toBe('/tickets/t1');
  expect(screen.queryByText('Target')).toBeNull();
  fireEvent.click(screen.getByText('Askus Partners (1)'));
  expect(await screen.findByText('1 of 4 products achieved')).toBeTruthy();
  fireEvent.click(screen.getByText('Askus Partners - Freelancers (1)'));
  expect(await screen.findByText('Commission earned')).toBeTruthy();
}, 20_000);
