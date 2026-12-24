import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NewPolicyDetails from '../src/components/NewPolicyDetails';
import { api } from '../src/api/mockApi';
import type { Ticket } from '../src/types';

vi.mock('../src/api/mockApi', () => ({ api: { updateTicket: vi.fn(), updatePayment: vi.fn() } }));
vi.mock('../src/components/PartnerSelect', () => ({ default: () => <span>partner</span> }));
vi.mock('../src/components/DocBox', () => ({ default: () => <span>file</span> }));
vi.mock('../src/components/InsuranceCoverFields', () => ({ COVERS: [] }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const ticket = (more: object) => ({ id: 't1', ticketType: 'Insurance', status: 'Open', documents: [], payment: { amount: 0, paymentStatus: 'Pending' }, ...more }) as unknown as Ticket;

describe('new policy details', () => {
  it('shows cashback, then the policy copy and payment, then the referral on its own', () => {
    const { container } = render(<NewPolicyDetails ticket={ticket({})} onSaved={vi.fn()} />);
    const titles = [...container.querySelectorAll('.td-card-head > span:nth-child(2)')].map((e) => e.textContent);
    expect(titles.slice(2, 5)).toEqual(['Cashback to the customer', 'Customer policy copy and payment', 'Referral commission']);
  });

  it('will not save a referred work item without the commission, even if the saved details said no referral', async () => {
    render(<NewPolicyDetails ticket={ticket({ referredById: 'p1', newPolicy: { isReferral: false } })} onSaved={vi.fn()} />);
    expect((screen.getByRole('checkbox', { name: 'Came through an Askus Partner' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(screen.getByText('Enter the referral commission')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Referral commission (INR)'), { target: { value: '0' } });
    await waitFor(() => expect(screen.getByText('Must be more than 0')).toBeTruthy());
    expect(api.updateTicket).not.toHaveBeenCalled();
  });
});
