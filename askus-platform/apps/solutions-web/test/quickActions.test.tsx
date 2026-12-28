// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import QuickActions, { canStartRenewal, reminders } from '../src/components/QuickActions';
import { askLost } from '../src/components/askLost';
import { api } from '../src/api/mockApi';
import type { Ticket } from '../src/types';

const noted = vi.hoisted(() => vi.fn());
vi.mock('../src/api/mockApi', () => ({ api: { escalateTicket: vi.fn() } }));
vi.mock('../src/api/sent', () => ({ noteSent: (id: string, what: string) => (via: string) => noted(id, what, via) }));
beforeEach(() => vi.stubGlobal('open', vi.fn()));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const ticket = (more: object = {}) => ({ id: 't1', ticketNumber: 'TKT-1', ticketType: 'Insurance', status: 'Open', customerName: 'Mani', customerMobile: '9000000001', vehicleRegNo: 'TN38CL6129', createdAt: '2020-01-01',
  policy: { expiryDate: '2030-12-30' }, payment: { amount: 1000, collectedAmount: 400, paymentStatus: 'Pending' }, documents: [{ id: 'd1', type: 'RC', fileName: 'rc.pdf' }], ...more }) as unknown as Ticket;
const show = (t: Ticket) => render(<MemoryRouter><QuickActions ticket={t} onDone={vi.fn()} /></MemoryRouter>);
const buttons = () => screen.getAllByRole('button').map((b) => b.textContent);

it('writes a reminder for what is really open, and sends it through the person\'s own app', async () => {
  const all = reminders(ticket());
  expect(all.map((r) => r.kind)).toEqual(['Payment', 'Renewal', 'Documents']);
  expect(all[0].text).toContain('₹600 for TN38CL6129 is pending');
  expect(all[1].text).toContain('expires on 30/12/2030');
  expect(all[2].text).toContain('previous insurance copy, Aadhaar, PAN');
  show(ticket());
  fireEvent.click(screen.getByRole('button', { name: 'Send reminder' }));
  fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'Please pay today' } });
  expect(screen.queryByRole('button', { name: /Copy link/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /WhatsApp/ }));
  expect(window.open).toHaveBeenCalledWith('https://wa.me/919000000001?text=Please%20pay%20today', '_blank', expect.anything());
  expect(noted).toHaveBeenCalledWith('t1', 'reminder', 'whatsapp');
});

it('offers the policy copy once it is uploaded, a renewal once it is time, and nothing that cannot work', () => {
  show(ticket());
  const copy = () => screen.getByRole('button', { name: 'Send policy copy' }) as HTMLButtonElement;
  expect(copy().disabled).toBe(true);
  expect(buttons()).not.toContain('Start renewal');
  cleanup();
  show(ticket({ status: 'Closed', documents: [{ id: 'p', type: 'PolicyCopy', fileName: 'p.pdf' }] }));
  expect(copy().disabled).toBe(false);
  expect(buttons()).toEqual(['Send policy copy', 'Start renewal']);
  expect(canStartRenewal(ticket({ status: 'Closed', createdAt: new Date().toISOString() }))).toBe(false);
  cleanup();
  show(ticket({ ticketType: 'General', customerMobile: '' }));
  expect(buttons()).toEqual(['Escalate work item']);
});

it('escalates with a reason, and says plainly when nobody could be told', async () => {
  vi.mocked(api.escalateTicket).mockResolvedValue({ told: [], missed: ['Boss'] });
  show(ticket());
  fireEvent.click(screen.getByRole('button', { name: 'Escalate work item' }));
  fireEvent.change(await screen.findByPlaceholderText(/What is the problem/), { target: { value: 'Angry customer' } });
  const ok = () => screen.getByRole('button', { name: 'Escalate' }) as HTMLButtonElement;
  await waitFor(() => expect(ok().disabled).toBe(false));
  fireEvent.click(ok());
  await waitFor(() => expect(api.escalateTicket).toHaveBeenCalledWith('t1', 'Angry customer'));
  await waitFor(() => expect(screen.getByText(/no message could be sent to Boss/)).toBeTruthy());
});

it('needs a reason to mark a customer Lost', async () => {
  const answer = askLost('TKT-1');
  const ok = await screen.findByRole('button', { name: 'Mark as Lost' }) as HTMLButtonElement;
  expect(ok.disabled).toBe(true);
  const choose = (what: string) => { fireEvent.mouseDown(document.querySelector('.ant-modal .ant-select-selector')!); fireEvent.click([...document.querySelectorAll('.ant-select-item-option')].find((o) => o.textContent === what)!); };
  choose('Other');
  await waitFor(() => expect(ok.disabled).toBe(true));
  choose('Price too high');
  await waitFor(() => expect(ok.disabled).toBe(false));
  fireEvent.change(screen.getByLabelText('More details'), { target: { value: 'PB was 900 less' } });
  fireEvent.click(ok);
  expect(await answer).toBe('Price too high: PB was 900 less');
});
