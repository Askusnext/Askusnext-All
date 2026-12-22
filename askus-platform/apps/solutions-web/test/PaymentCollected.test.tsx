import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { message } from 'antd';
import PaymentCollected from '../src/components/PaymentCollected';
import { api } from '../src/api/mockApi';

vi.mock('../src/api/mockApi', () => ({ api: { updatePayment: vi.fn() } }));

const ticket = { id: 'ticket-1', status: 'Open' as const, payment: { amount: 100, paymentStatus: 'Paid' as const } };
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
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(api.updatePayment).toHaveBeenLastCalledWith(ticket.id, { collected: false }));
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
});
