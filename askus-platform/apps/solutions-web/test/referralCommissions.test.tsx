import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ReferralCommissionsPage from '../src/views/ReferralCommissionsPage';
import { apiClient } from '../src/api/api';

let role = 'SuperAdmin';
vi.mock('../src/store', () => ({ useAppSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { role } } }) }));
vi.mock('../src/api/api', () => ({ apiClient: { getReferralCommissions: vi.fn() } }));
afterEach(cleanup);

const item = (ticketNumber: string, more: object) => ({ ticketId: ticketNumber, ticketNumber, ticketType: 'Insurance', status: 'Open', customerName: 'Mani', vehicleRegNo: 'TN38', createdAt: '2026-12-01', amount: 300, estimated: false, paid: false, paidOn: null, mode: null, reference: null, ...more });
const pal = { id: 'p1', name: 'Pal', total: 700, paid: 300, pending: 400, items: [item('T-1', { paid: true, paidOn: '2026-12-20', mode: 'UPI', reference: 'U1' }), item('T-2', { amount: 400, estimated: true })] };
const show = () => render(<MemoryRouter><ReferralCommissionsPage /></MemoryRouter>);

it('lists each partner with what is paid and pending, and opens to their work items', async () => {
  vi.mocked(apiClient.getReferralCommissions).mockResolvedValue({ total: 750, paid: 300, pending: 450, partners: [pal, { id: 'p2', name: 'Bala', total: 50, paid: 0, pending: 50, items: [item('T-3', { amount: 50 })] }] });
  show();
  fireEvent.click(await screen.findByText('Pal'));
  expect(screen.getByText('₹450')).toBeTruthy();
  expect((await screen.findByRole('link', { name: 'T-1' })).getAttribute('href')).toBe('/tickets/T-1');
  expect(screen.getByText('20/12/2026')).toBeTruthy();
  expect(screen.getByText(/from slab, not saved yet/)).toBeTruthy();
  fireEvent.click(screen.getByText('Paid', { selector: '.ant-segmented-item-label' }));
  await waitFor(() => expect(screen.queryByText('Bala')).toBeNull());
  expect(screen.queryByText('T-2')).toBeNull();
});

it('shows a partner their own list straight away', async () => {
  role = 'Agent';
  vi.mocked(apiClient.getReferralCommissions).mockResolvedValue({ total: 700, paid: 300, pending: 400, partners: [pal] });
  show();
  expect(await screen.findByRole('link', { name: 'T-1' })).toBeTruthy();
  expect(screen.queryByLabelText('Askus Partner')).toBeNull();
});
