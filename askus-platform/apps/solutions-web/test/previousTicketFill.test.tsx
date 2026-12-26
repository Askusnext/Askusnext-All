// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import dayjs from 'dayjs';
import TicketFormPage from '../src/views/TicketFormPage';
import { fromPreviousTicket } from '../src/lib/previousTicket';
import { api } from '../src/api/mockApi';
import type { Ticket } from '../src/types';

vi.mock('../src/api/mockApi', () => ({ api: { vehicleCheck: vi.fn(), getTicketById: vi.fn(), createTicket: vi.fn(), updateTicket: vi.fn() } }));
vi.mock('../src/store', () => ({ useAppSelector: (f: (s: unknown) => unknown) => f({ auth: { user: { id: 'u', role: 'Employee' } } }) }));
vi.mock('../src/components/PartnerSelect', () => ({ default: () => null }));
vi.mock('../src/components/AssigneeSelect', () => ({ default: () => null }));

const old = {
  id: 'old', ticketType: 'Insurance', status: 'Closed', customerName: 'Mani', customerMobile: '9000000001', vehicleName: 'Honda City ZX', vehicleRegNo: 'TN38CL6129',
  policy: { insurer: 'Oriental', policyType: 'Comprehensive', policyNumber: 'OLD-1', idv: 500000, ncbPercent: 20, startDate: '2024-12-01', expiryDate: '2025-11-30', lastInsuranceAmount: 9000 },
  newPolicy: { insurer: 'Digit', policyNumber: 'NEW-1', coverType: 'Third Party', idv: 450000, ncbPercent: 25, startDate: '2025-12-01', expiryDate: '2026-11-30', totalPremium: 12000 },
  payment: { amount: 12000 },
  insuranceDetails: { vehicleType: 'Car', chassisNumber: 'CH1', engineNumber: 'EN1', vehicleColour: 'White', claimMade: true, tpExpiryDate: '2025-11-30', newCoverType: 'Comprehensive', newIdv: 450000, preferredInsurers: [], addOns: ['Zero Dep'], nominee: null },
} as unknown as Ticket;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('makes the policy issued last year the previous policy, and leaves this year\'s answers open', () => {
  const v = fromPreviousTicket(old) as Record<string, any>;
  expect(v).toMatchObject({ insurer: 'Digit', policyNumber: 'NEW-1', policyType: 'ThirdParty', ncb: 25, lastInsuranceAmount: 12000, ownerName: 'Mani', make: 'Honda', model: 'City ZX', chassisNo: 'CH1', newIdv: 450000 });
  expect(dayjs(v.expiryDate).format('YYYY-MM-DD')).toBe('2026-11-30');
  expect(dayjs(v.tpExpiryDate).format('YYYY-MM-DD')).toBe('2026-11-30');
  for (const k of ['netPremium', 'claimMade', 'status', 'dueDate', 'notes']) expect(v).not.toHaveProperty(k);
});

it('asks for the registration number first, fills the form from an old work item, keeps what was typed, and empties it for another vehicle', async () => {
  vi.mocked(api.vehicleCheck).mockImplementation(async (r: string) => (r === 'TN38CL6129' ? { exists: true, recent: false, ticketId: 'old', ticketNumber: 'TKT-1', canOpen: true } : null));
  vi.mocked(api.getTicketById).mockResolvedValue(old);
  const { container } = render(<MemoryRouter initialEntries={['/tickets/new?type=Insurance']}><TicketFormPage /></MemoryRouter>);
  const field = (id: string) => container.querySelector(`#${id}`) as HTMLInputElement;
  expect(container.querySelector('form input')?.id).toBe('vehicleRegNo');
  fireEvent.change(field('colour'), { target: { value: 'Red' } });
  fireEvent.change(field('vehicleRegNo'), { target: { value: 'tn 38 cl 6129' } });
  await waitFor(() => expect(field('ownerName').value).toBe('Mani'), { timeout: 5000 });
  expect(field('chassisNo').value).toBe('CH1');
  expect(field('policyNumber').value).toBe('NEW-1');
  expect(field('colour').value).toBe('Red');
  expect(screen.getByText(/Details filled in from the earlier work item \(TKT-1\)/)).toBeTruthy();
  fireEvent.change(field('vehicleRegNo'), { target: { value: 'TN01AA0001' } });
  await waitFor(() => expect(field('ownerName').value).toBe(''));
  expect(field('colour').value).toBe('Red');
}, 20000);

it('fills nothing in when the work item is recent', async () => {
  vi.mocked(api.getTicketById).mockClear();
  vi.mocked(api.vehicleCheck).mockResolvedValue({ exists: true, recent: true, ticketId: 'old', ticketNumber: 'TKT-1', canOpen: true });
  const { container } = render(<MemoryRouter initialEntries={['/tickets/new?type=Insurance']}><TicketFormPage /></MemoryRouter>);
  fireEvent.change(container.querySelector('#vehicleRegNo')!, { target: { value: 'TN38CL6129' } });
  expect(await screen.findByRole('button', { name: 'Open TKT-1' }, { timeout: 5000 })).toBeTruthy();
  expect(api.getTicketById).not.toHaveBeenCalled();
}, 20000);
