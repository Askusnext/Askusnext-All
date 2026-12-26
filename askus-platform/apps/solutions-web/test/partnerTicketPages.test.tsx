// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TicketDetailPage from '../src/views/TicketDetailPage';
import TicketFormPage from '../src/views/TicketFormPage';

let role = 'Agent';
const ticket = {
  id: 't1', ticketNumber: 'TKT-1', title: 'Bike', ticketType: 'Insurance', status: 'Open', priority: 'High', customerName: 'Mani', customerMobile: '9', vehicleRegNo: 'TN38CL6129', vehicleName: 'Honda Shine',
  policy: { insurer: 'Digit', policyType: 'Comprehensive', netPremium: 0, gst: 0, totalPremium: 0, ncbPercent: 0, startDate: '2026-01-01', expiryDate: '2026-12-31', insuranceStatus: 'Active' },
  payment: { amount: 0, paymentStatus: 'Pending' }, documents: [{ id: 'd', type: 'RC', fileName: 'rc.pdf', fileUrl: '', fileSizeBytes: 1, uploadedAt: '' }], activityLog: [], createdAt: '2026-12-26', updatedAt: '2026-12-26',
};
vi.mock('../src/store', () => ({ useAppSelector: (f: (s: unknown) => unknown) => f({ auth: { user: { id: 'u', role, permissions: ['tickets'] } } }) }));
vi.mock('../src/hooks', () => ({ useTicket: () => ({ ticket: { ...ticket, canEdit: role !== 'Agent' }, loading: false, refetch: vi.fn() }), useMutation: () => ({ mutate: vi.fn(), loading: false }) }));
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/tickets/new" element={<TicketFormPage />} /><Route path="/tickets/:id" element={<TicketDetailPage />} /></Routes></MemoryRouter>);
const tabs = () => screen.getAllByRole('tab').map((t) => t.textContent);

it('lets a partner follow their work item, add files and comment, without the staff tabs', () => {
  role = 'Agent';
  open('/tickets/t1');
  expect(tabs()).toEqual(['Vehicle', 'Previous Insurance', 'Quote to Customer', 'Documents', 'Comments']);
  expect(screen.getByText(/You can add documents and comments here/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Documents' }));
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Comments' }));
  expect((screen.getByRole('button', { name: 'Post comment' }) as HTMLButtonElement).disabled).toBe(false);
});

it('keeps every tab for staff', () => {
  role = 'Employee';
  open('/tickets/t1');
  expect(tabs()).toEqual(expect.arrayContaining(['Internal Quotes', 'New Policy Details']));
});

it('gives a partner the insurance form even when the address asks for office work, without the staff choices', () => {
  role = 'Agent';
  const { container } = open('/tickets/new?type=General');
  expect(container.querySelector('#vehicleRegNo')).toBeTruthy();
  expect(container.querySelector('#isReferral')).toBeNull();
  expect(container.querySelector('#assignedToId')).toBeNull();
  expect(container.querySelector('#status')?.closest('.ant-form-item-hidden')).toBeTruthy();
});
