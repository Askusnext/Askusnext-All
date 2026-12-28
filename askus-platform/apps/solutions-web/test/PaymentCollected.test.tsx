import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { message } from 'antd';
import PaymentCollected from '../src/components/PaymentCollected';
import { api } from '../src/api/mockApi';
import { askComment } from '../src/components/askComment';

vi.mock('../src/api/mockApi', () => ({ api: { updatePayment: vi.fn(), addReceipt: vi.fn(), cancelReceipt: vi.fn() } }));
vi.mock('../src/components/askComment', () => ({ askComment: vi.fn() }));

const ticket = { id: 'ticket-1', ticketType: 'CCSwipe' as const, status: 'Open' as const, payment: { amount: 100, paymentStatus: 'Paid' as const, collectedAmount: 100 }, documents: [] };
afterEach(() => { cleanup(); message.destroy(); vi.restoreAllMocks(); vi.mocked(api.updatePayment).mockReset(); });

describe('payment collection confirmation', () => {
  it('does not infer confirmation from Paid and saves only after a manual click', async () => {
    vi.mocked(api.updatePayment).mockResolvedValue(undefined);
    const onSaved = vi.fn();
    const { rerender } = render(<PaymentCollected ticket={ticket} onSaved={onSaved} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect(api.updatePayment).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Payment collected' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(api.updatePayment).toHaveBeenCalledWith(ticket.id, { collected: true });
    rerender(<PaymentCollected ticket={{ ...ticket, payment: { ...ticket.payment, collected: true } }} onSaved={onSaved} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    // Without a reason nothing changes.
    vi.mocked(askComment).mockResolvedValueOnce(null).mockResolvedValueOnce('Cheque bounced');
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(askComment).toHaveBeenCalledOnce());
    expect(api.updatePayment).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(api.updatePayment).toHaveBeenLastCalledWith(ticket.id, { collected: false, reason: 'Cheque bounced' }));
  });

  it('shows the balance after cashback, and adds what was received now', async () => {
    vi.mocked(api.updatePayment).mockResolvedValue(undefined);
    render(<PaymentCollected ticket={{ ...ticket, payment: { amount: 10000, cashbackAmount: 500, collectedAmount: 6000, paymentStatus: 'Paid' } }} onSaved={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('Payment pending: ₹3,500 remaining');
    fireEvent.change(screen.getByLabelText('Received now (INR)'), { target: { value: '3500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add amount' }));
    await waitFor(() => expect(api.addReceipt).toHaveBeenCalledWith(ticket.id, { amount: 3500, receivedOn: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), mode: undefined }));
    fireEvent.change(screen.getByLabelText('Total amount (INR)'), { target: { value: '9000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save amounts' }));
    await waitFor(() => expect(api.updatePayment).toHaveBeenCalledWith(ticket.id, { amount: 9000, cashbackAmount: 500 }));
  });

  it('lists the money received; a wrong entry is cancelled with a reason, and all is locked once ticked', async () => {
    const receipts = [
      { id: 'a', amount: 60, receivedOn: '2026-12-27', mode: 'Cash', byName: 'Asha' },
      { id: 'b', amount: 6, byName: 'Asha', cancelled: { byName: 'Bala', at: '', reason: 'Typed wrong' } },
      { id: 'c', amount: 40, byName: 'Customer (PayU)', transactionId: 'x' },
    ];
    const payment = { amount: 200, paymentStatus: 'Paid' as const, collectedAmount: 100, receipts };
    const { rerender } = render(<PaymentCollected ticket={{ ...ticket, payment }} onSaved={vi.fn()} />);
    expect(screen.getByText('27/12/2026 · Cash · Asha')).toBeTruthy();
    expect(screen.getByText('Cancelled by Bala: Typed wrong')).toBeTruthy();
    // Neither the cancelled entry nor money from the gateway can be cancelled.
    const cancel = screen.getAllByRole('button', { name: /Cancel the entry/ });
    expect(cancel).toHaveLength(1);
    vi.mocked(askComment).mockResolvedValueOnce('Wrong customer');
    fireEvent.click(cancel[0]);
    await waitFor(() => expect(api.cancelReceipt).toHaveBeenCalledWith(ticket.id, 'a', 'Wrong customer'));
    // A tick that is not true any more shows as unticked, and the amounts stay open.
    rerender(<PaymentCollected ticket={{ ...ticket, payment: { ...payment, collected: true } }} onSaved={vi.fn()} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByLabelText('Received now (INR)')).toBeTruthy();
    rerender(<PaymentCollected ticket={{ ...ticket, payment: { ...payment, amount: 100, collected: true } }} onSaved={vi.fn()} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText('Received now (INR)')).toBeNull();
    expect(screen.queryByRole('button', { name: /Cancel the entry/ })).toBeNull();
    rerender(<PaymentCollected ticket={{ ...ticket, status: 'Resolved', payment: { ...payment, amount: 100, collected: true } }} onSaved={vi.fn()} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
  });

  it('shows save errors without displaying a successful confirmation', async () => {
    vi.mocked(api.updatePayment).mockRejectedValue(new Error('Payment update failed'));
    const error = vi.spyOn(message, 'error');
    const onSaved = vi.fn();
    render(<PaymentCollected ticket={ticket} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(error).toHaveBeenCalledWith('Payment update failed'));
    expect(onSaved).not.toHaveBeenCalled();
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });

  it('keeps "Payment collected" disabled until the full balance is received', () => {
    render(<PaymentCollected ticket={{ ...ticket, payment: { amount: 10000, collectedAmount: 6000, paymentStatus: 'Paid' } }} onSaved={vi.fn()} />);
    const box = screen.getByRole('checkbox', { name: 'Payment collected' }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(screen.getByText(/Collect the full/)).toBeTruthy();
  });

  it('keeps it disabled for insurance until any cashback and referral commission are themselves paid out', () => {
    const insurance = { id: 'i1', ticketType: 'Insurance' as const, status: 'Open' as const, documents: [], referredById: 'partner-1',
      payment: { amount: 0, paymentStatus: 'Paid' as const, collectedAmount: 11800 },
      newPolicy: { totalPremium: 11800, hasCashback: true, cashbackAmount: 500 } };
    render(<PaymentCollected ticket={insurance} onSaved={vi.fn()} />);
    let box = screen.getByRole('checkbox', { name: 'Payment collected' }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(screen.getByText(/Pay out the cashback and referral commission first/)).toBeTruthy();

    const paidOut = { ...insurance, newPolicy: { ...insurance.newPolicy, cashbackGiven: 'sent' as const, cashbackMode: 'Cash', cashbackPaidOn: '2026-12-20',
      isReferral: true, referralPartnerId: 'partner-1', referralCommission: 800, referralMode: 'Cash', referralPaidOn: '2026-12-20' } };
    render(<PaymentCollected ticket={paidOut} onSaved={vi.fn()} />);
    box = screen.getAllByRole('checkbox', { name: 'Payment collected' }).at(-1) as HTMLInputElement;
    expect(box.disabled).toBe(false);
  });
});
