import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NewPolicyDetails from '../src/components/NewPolicyDetails';
import { api } from '../src/api/mockApi';
import { quoteFor } from '../src/lib/newPolicy';
import type { Ticket } from '../src/types';

vi.mock('../src/api/mockApi', () => ({ api: { updateTicket: vi.fn(), updatePayment: vi.fn() } }));
vi.mock('../src/components/PartnerSelect', () => ({ default: () => <span>partner</span> }));
vi.mock('../src/components/DocBox', () => ({ default: ({ kind }: { kind: string }) => <span>file {kind}</span> }));
vi.mock('../src/components/AssigneeSelect', () => ({ default: () => <span>employee</span> }));
vi.mock('../src/components/InsuranceCoverFields', () => ({ COVERS: [] }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const ticket = (more: object) => ({ id: 't1', ticketType: 'Insurance', status: 'Open', documents: [], payment: { amount: 0, paymentStatus: 'Pending' }, ...more }) as unknown as Ticket;

describe('new policy details', () => {
  it('shows cashback, then the policy copy and payment, then the referral on its own', () => {
    const { container } = render(<NewPolicyDetails ticket={ticket({})} onSaved={vi.fn()} />);
    const titles = [...container.querySelectorAll('.td-card-head > span:nth-child(2)')].map((e) => e.textContent);
    expect(titles.slice(2, 5)).toEqual(['Cashback to the customer', 'Customer policy copy and payment', 'Referral commission']);
    expect(titles.slice(-2)).toEqual(['Internal notes', 'Payment collected']);
  });

  it('will not save a referred work item without the commission, even if the saved details said no referral', async () => {
    render(<NewPolicyDetails ticket={ticket({ referredById: 'p1', newPolicy: { isReferral: false } })} onSaved={vi.fn()} />);
    expect((screen.getByRole('checkbox', { name: 'Came through an Askus Partner' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(screen.getByText('Enter the referral commission')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Commission (INR)'), { target: { value: '0' } });
    await waitFor(() => expect(screen.getByText('Must be more than 0')).toBeTruthy());
    expect(api.updateTicket).not.toHaveBeenCalled();
  });

  const full = { insurer: 'Acko', policyNumber: 'P1', coverType: 'Third Party', startDate: '2026-12-25', expiryDate: '2027-12-24', ncbPercent: 0,
    netPremium: 714, gst: 128.52, totalPremium: 842.52, internalNotes: 'Checked', hasCashback: true, cashbackGiven: 'sent', cashbackMode: 'Cash', cashbackPaidOn: '2026-12-24' };
  it('has no checklist box, and saves the total commission with the rest', async () => {
    vi.mocked(api.updateTicket).mockResolvedValue({} as never);
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ documents: [{ type: 'PolicyCopy' }], newPolicy: { ...full, cashbackAmount: 50, customerPayMode: 'Cash', checklistCompleted: true } })} />);
    expect(screen.queryByText(/checklist/i)).toBeNull();
    fireEvent.change(screen.getByLabelText('Total Commission (INR)'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    await waitFor(() => expect(api.updateTicket).toHaveBeenCalled());
    const saved = (vi.mocked(api.updateTicket).mock.calls[0][1] as { newPolicy: object }).newPolicy;
    expect(saved).toMatchObject({ totalCommission: 150, cashbackAmount: 50, expiryDate: '2027-12-24' });
    expect(saved).not.toHaveProperty('checklistCompleted');
  });

  it('opens "Payment collected" as soon as the payouts are typed, and ticking saves the details before the confirmation', async () => {
    const order: string[] = [];
    vi.mocked(api.updateTicket).mockImplementation(async () => { order.push('details'); return {} as never; });
    vi.mocked(api.updatePayment).mockImplementation(async () => { order.push('payment'); });
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ referredById: 'p1', payment: { amount: 0, paymentStatus: 'Pending', collectedAmount: 842.52 },
      // The mode and date are saved; the amounts are only typed below.
      newPolicy: { netPremium: 714, gst: 128.52, totalPremium: 842.52, hasCashback: true, cashbackGiven: 'sent', cashbackMode: 'Cash', cashbackPaidOn: '2026-12-24', referralMode: 'Cash', referralPaidOn: '2026-12-24' } })} />);
    const paid = () => screen.getByRole('checkbox', { name: 'Payment collected' }) as HTMLInputElement;
    expect(paid().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Cashback (INR)'), { target: { value: '50' } });
    expect(paid().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Commission (INR)'), { target: { value: '50' } });
    await waitFor(() => expect(paid().disabled).toBe(false));
    expect(api.updateTicket).not.toHaveBeenCalled();
    fireEvent.click(paid());
    await waitFor(() => expect(order).toEqual(['details', 'payment']));
    expect(vi.mocked(api.updateTicket).mock.calls[0][1]).toMatchObject({ newPolicy: { cashbackAmount: 50, referralCommission: 50, cashbackPaidOn: '2026-12-24' } });
    expect(api.updatePayment).toHaveBeenCalledWith('t1', { collected: true });
  });

  it('asks which employee paid, whether the money came back, and for its screenshot', async () => {
    const details = { totalPremium: 100, paidByStaff: true, staffPayerId: 'e1', staffRepaidMode: 'UPI' };
    const collected = { payment: { amount: 0, paymentStatus: 'Pending', collectedAmount: 100 } };
    const paid = () => screen.getByRole('checkbox', { name: 'Payment collected' }) as HTMLInputElement;
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...collected, newPolicy: { totalPremium: 100 } })} />);
    expect(screen.queryByText('Which employee paid?')).toBeNull();
    expect(paid().disabled).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Online payment paid by Askus employee' }));
    await waitFor(() => expect(screen.getByText('Which employee paid?')).toBeTruthy());
    expect(paid().disabled).toBe(true);
    cleanup();
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...collected, newPolicy: details })} />);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Yes' })).toBeTruthy());
    expect(screen.queryByText('file PaymentProof')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Not yet' }));
    await waitFor(() => expect(screen.getByText(/cannot be resolved or closed/)).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    await waitFor(() => expect(screen.queryByText(/cannot be resolved or closed/)).toBeNull());
    await waitFor(() => expect(screen.getByText('How did the customer pay the employee?')).toBeTruthy());
    // Paid online: the same proof as any other payment. Nothing of it for cash.
    for (const label of ["Customer's UPI ID", 'Customer paid on', 'UTR / transaction ID']) expect(screen.getByText(label)).toBeTruthy();
    expect(paid().disabled).toBe(true);
    cleanup();
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...collected, newPolicy: { ...details, staffRepaid: true, staffRepaidMode: 'Cash' } })} />);
    await waitFor(() => expect(paid().disabled).toBe(false));
    expect(screen.queryByText('Customer paid on')).toBeNull();
    cleanup();
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...collected, documents: [{ type: 'PaymentProof' }], newPolicy: { ...details, staffRepaid: true } })} />);
    await waitFor(() => expect(screen.getByText('file PaymentProof')).toBeTruthy());
    expect(paid().disabled).toBe(true); // the screenshot alone is not enough
    cleanup();
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...collected, documents: [{ type: 'PaymentProof' }], newPolicy: { ...details, staffRepaid: true, staffRepaidOn: '2026-12-20', staffRepaidReference: '672418095367' } })} />);
    await waitFor(() => expect(paid().disabled).toBe(false));
  }, 20_000);

  it('points out details that cannot be right, and asks to check a start before the old policy ends', async () => {
    const policy = { insurer: 'Digit', expiryDate: '2026-12-30' };
    const boxFor = (more: object, t: object = {}) => { cleanup(); render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ policy, newPolicy: { ...full, startDate: '2026-12-31', expiryDate: '2027-12-30', ...more }, ...t })} />); };
    const overlap = () => screen.queryByRole('checkbox', { name: /policy copy really shows this start date/ }) as HTMLInputElement | null;
    boxFor({});
    await waitFor(() => expect(screen.getByText('Policy details')).toBeTruthy());
    expect(overlap()).toBeNull();
    expect(screen.queryByText(/whole number of years/)).toBeNull();
    boxFor({ ncbPercent: 37, totalPremium: 5000 });
    await waitFor(() => expect(screen.getByText(/not 37%/)).toBeTruthy());
    expect(screen.getByText(/not ₹5,000/)).toBeTruthy();
    boxFor({ expiryDate: '2027-12-20' });
    await waitFor(() => expect(screen.getByText(/whole number of years/)).toBeTruthy());
    boxFor({ startDate: '2026-12-27', expiryDate: '2027-12-26' });
    await waitFor(() => expect(screen.getByText(/the old one runs until 30\/12\/2026/)).toBeTruthy());
    fireEvent.click(overlap()!);
    await waitFor(() => expect(screen.queryByText(/the old one runs until/)).toBeNull());
    expect(overlap()!.checked).toBe(true);
    // Finished: the kept old expiry counts, not the new one.
    boxFor({}, { status: 'Resolved', policy: { ...policy, expiryDate: '2027-12-30', previousExpiryDate: '2026-12-30' } });
    await waitFor(() => expect(screen.getByText('Policy details')).toBeTruthy());
    expect(overlap()).toBeNull();
  });

  it('keeps what is typed when someone else saves, sends what it started from, and asks before replacing theirs', async () => {
    const first = { ...full, cashbackAmount: 50, customerPayMode: 'Cash', totalCommission: 500 };
    const conflict = Object.assign(new Error('Sam also changed policy number (now AB1).'), { code: 'EDIT_CONFLICT' });
    vi.mocked(api.updateTicket).mockRejectedValue(conflict);
    const docs = { documents: [{ type: 'PolicyCopy' }] };
    const { rerender } = render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...docs, newPolicy: first })} />);
    const number = () => screen.getByLabelText('Policy Number') as HTMLInputElement;
    fireEvent.change(number(), { target: { value: 'MINE' } });
    rerender(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ ...docs, newPolicy: { ...first, policyNumber: 'AB1' } })} />);
    await waitFor(() => expect(screen.getByText(/Someone else saved this work item while you were typing/)).toBeTruthy());
    expect(number().value).toBe('MINE');
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Do not save' }, { timeout: 8000 }));
    await waitFor(() => expect(screen.getByText(/Not saved. What you typed is still here/)).toBeTruthy());
    expect(api.updateTicket).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.updateTicket).mock.calls[0][1]).toMatchObject({ newPolicy: { policyNumber: 'MINE' }, was: { newPolicy: { policyNumber: 'P1' }, referredById: null }, seen: { newPolicy: { policyNumber: 'P1' } } });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    const yes = await screen.findAllByRole('button', { name: 'Save mine over theirs' }, { timeout: 8000 });
    vi.mocked(api.updateTicket).mockResolvedValue({} as never);
    fireEvent.click(yes.at(-1)!);
    await waitFor(() => expect(api.updateTicket).toHaveBeenCalledTimes(3));
    expect(vi.mocked(api.updateTicket).mock.calls[2][1]).toMatchObject({ overwrite: true });
  }, 20_000);

  it('does not confirm the payment when the details could not be saved', async () => {
    vi.mocked(api.updateTicket).mockRejectedValue(new Error('No connection'));
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ newPolicy: { totalPremium: 0 } })} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Payment collected' }));
    await waitFor(() => expect(screen.getByText('No connection')).toBeTruthy());
    expect(api.updatePayment).not.toHaveBeenCalled();
  });

  const quotes = { rows: [
    { insurer: 'National Insurance', policyType: 'Third Party', tpPremium: 714, policyAmount: 843, commission: 150, offer: 60 },
    { insurer: 'National Insurance', policyType: 'Zero Depreciation', idv: 50000, odPremium: 1000, tpPremium: 714, policyAmount: 2023, commission: 300, offer: 150 },
    { insurer: 'Digit', policyType: 'Comprehensive', idv: 48000, odPremium: 500, tpPremium: 714, policyAmount: 1433 },
  ] };
  const value = (label: string) => (screen.queryByLabelText(label) as HTMLInputElement | null)?.value;
  const choose = (name: string) => {
    fireEvent.mouseDown(document.querySelector('#insurer')!);
    fireEvent.click(document.querySelector(`.ant-select-item-option[title="${name}"]`)!);
  };

  it('lists only the quoted insurers, and choosing one fills in its figures', async () => {
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ quotationComparison: quotes, insuranceDetails: { newCoverType: 'Third Party' }, payment: { amount: 0, paymentStatus: 'Pending', insurer: 'Acko' } })} />);
    fireEvent.mouseDown(document.querySelector('#insurer')!);
    expect([...document.querySelectorAll('.ant-select-item-option')].map((e) => e.getAttribute('title'))).toEqual(['National Insurance', 'Digit']);
    choose('National Insurance');
    await waitFor(() => expect(value('Total Premium (INR)')).toBe('843'));
    expect([value('Net Premium (INR)'), value('GST 18% (INR)'), value('Total Commission (INR)')]).toEqual(['714', '129', '150']);
    await waitFor(() => expect(value('Cashback (INR)')).toBe('60'));
    // Digit has neither a commission nor a discount: National's must not stay behind.
    choose('Digit');
    await waitFor(() => expect(value('IDV (INR)')).toBe('48000'));
    expect([value('Total Premium (INR)'), value('Total Commission (INR)'), value('Cashback (INR)')]).toEqual(['1433', '', undefined]);
  });

  it('leaves saved details and a cashback already paid as they are', async () => {
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ quotationComparison: quotes, newPolicy: { ...full, cashbackAmount: 50 } })} />);
    expect([value('Total Premium (INR)'), value('Cashback (INR)')]).toEqual(['842.52', '50']);
    choose('National Insurance');
    await waitFor(() => expect(value('Total Premium (INR)')).toBe('843'));
    expect(value('Cashback (INR)')).toBe('50');
  });

  it('fills an empty total commission from the quote, even one entered later, and keeps an amount typed in', async () => {
    const commission = () => value('Total Commission (INR)');
    const saved = { insurer: 'Digit', coverType: 'Comprehensive', totalPremium: 1433 };
    const withCommission = { rows: [{ ...quotes.rows[2], commission: 200 }] };
    const { rerender } = render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ quotationComparison: quotes, newPolicy: saved })} />);
    await waitFor(() => expect(screen.getByText(/No commission % in this quote/)).toBeTruthy());
    rerender(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ quotationComparison: withCommission, newPolicy: saved })} />);
    await waitFor(() => expect(commission()).toBe('200'));
    expect(screen.queryByText(/No commission % in this quote/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Total Commission (INR)'), { target: { value: '180' } });
    await waitFor(() => expect(commission()).toBe('180'));
    cleanup();
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ quotationComparison: withCommission, newPolicy: { ...saved, totalCommission: 180 } })} />);
    await waitFor(() => expect(commission()).toBe('180'));
  });

  it('greys out what is filled in once resolved, and leaves the rest open', () => {
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ status: 'Resolved', newPolicy: { ...full, policyNumber: undefined, cashbackAmount: 50 } })} />);
    const disabled = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).disabled;
    expect([disabled('Net Premium (INR)'), disabled('Cashback (INR)'), disabled('Policy Number'), disabled('Total Commission (INR)')]).toEqual([true, true, false, false]);
    cleanup();
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ status: 'Reopened', newPolicy: full })} />);
    expect(disabled('Net Premium (INR)')).toBe(false);
  });

  it('asks for a payment of the cashback only when it is sent separately, and warns above the commission', async () => {
    const policy = { insurer: 'Acko', totalPremium: 1000, totalCommission: 100, hasCashback: true, cashbackAmount: 60 };
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ newPolicy: policy })} />);
    expect((screen.getByRole('radio', { name: 'Taken off the payment' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText('file CashbackProof')).toBeNull();
    expect(screen.queryByLabelText('Mode of payment')).toBeNull();
    await waitFor(() => expect(screen.getByText('Payment pending: ₹940 remaining')).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: 'Sent separately' }));
    await waitFor(() => expect(screen.getByLabelText('Mode of payment')).toBeTruthy());
    expect(screen.getByText('Payment pending: ₹1,000 remaining')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(screen.getByLabelText('Cashback (INR)'), { target: { value: '150' } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('₹50 more than the total commission of ₹100'));
    cleanup();
    // Older details with a payment on them: neither is assumed.
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ newPolicy: { ...policy, cashbackMode: 'UPI' } })} />);
    expect(screen.getAllByRole('radio').some((r) => (r as HTMLInputElement).checked)).toBe(false);
    expect(screen.getByText('How the cashback is given')).toBeTruthy();
  });

  it('tells a company\'s Third Party and package quotes apart by the cover', () => {
    expect(quoteFor(quotes.rows, 'national insurance', 'Comprehensive')?.idv).toBe(50000);
    expect(quoteFor(quotes.rows, 'National Insurance', 'Third Party')?.policyAmount).toBe(843);
    expect(quoteFor(quotes.rows, 'Acko')).toBeUndefined();
  });

  it('asks which quote was used when the company was quoted through more than one place', async () => {
    const row = (partner: string, policyAmount: number, commission: number) => ({ insurer: 'ICICI Lombard', policyType: 'Comprehensive', partner, policyAmount, commission });
    const two = { rows: [row('PB Partners - Activity Points', 1000, 90), row('Own Portal', 1200, 60)] };
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ quotationComparison: two, payment: { amount: 0, paymentStatus: 'Paid', insurer: 'ICICI Lombard', quoteRow: 1 } })} />);
    // The one the customer paid online comes first.
    await waitFor(() => expect(value('Total Premium (INR)')).toBe('1200'));
    expect(screen.getByTitle('Own Portal · Comprehensive · ₹1,200')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Booked Via' }));
    fireEvent.click(screen.getAllByText('PB Partners - Activity Points · Comprehensive · ₹1,000').at(-1)!);
    await waitFor(() => expect([value('Total Premium (INR)'), value('Total Commission (INR)')]).toEqual(['1000', '90']));
  });

  it('fills the partner commission from our share, but never over an amount typed in or already paid', async () => {
    const commission = () => value('Commission (INR)');
    const total = (v: string) => fireEvent.change(screen.getByLabelText('Total Commission (INR)'), { target: { value: v } });
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ newPolicy: { totalCommission: 1000 } })} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Came through an Askus Partner' }));
    await waitFor(() => expect(commission()).toBe('200'));
    total('1200');
    await waitFor(() => expect(commission()).toBe('240'));
    fireEvent.change(screen.getByLabelText('Commission (INR)'), { target: { value: '450' } });
    total('3000');
    await waitFor(() => expect(value('Total Commission (INR)')).toBe('3000'));
    expect(commission()).toBe('450');
    cleanup();

    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ referredById: 'p1', newPolicy: { totalCommission: 1000, referralCommission: 300, referralPaidOn: '2026-12-20' } })} />);
    await waitFor(() => expect(commission()).toBe('300'));
    total('3000');
    await waitFor(() => expect(value('Total Commission (INR)')).toBe('3000'));
    expect(commission()).toBe('300');
  });

  it('adds the cashback and the referral commission up, so one amount typed into both boxes is noticed', async () => {
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ referredById: 'p1', newPolicy: { ...full, totalCommission: 937, isReferral: true, cashbackAmount: 400, referralCommission: 400 } })} />);
    await waitFor(() => expect(screen.getByText('₹800 given in all')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Cashback (INR)'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Commission (INR)'), { target: { value: '300' } });
    await waitFor(() => expect(screen.getByText('₹400 given in all')).toBeTruthy());
  });

  it('shows the profit left from the total commission, and lets the referral be taken off the payment', async () => {
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ referredById: 'p1', payment: { amount: 0, paymentStatus: 'Pending', collectedAmount: 6101 },
      newPolicy: { ...full, netPremium: 5509, gst: 991.62, totalPremium: 6500.62, totalCommission: 937, cashbackGiven: 'discount', cashbackAmount: 100, isReferral: true, referralCommission: 300 } })} />);
    await waitFor(() => expect(screen.getByText('Profit ₹537')).toBeTruthy());
    expect(screen.getByText(/Payment pending: ₹299.62/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('radio', { name: 'Taken off the payment' }).at(-1)!);
    await waitFor(() => expect(screen.getByText('No balance pending')).toBeTruthy());
    expect(screen.getByText('Referral (taken off)')).toBeTruthy();
    expect(screen.getByText('Profit ₹537')).toBeTruthy();
  });

  it('asks for no referral payment when the total commission is 100 or less', async () => {
    render(<NewPolicyDetails onSaved={vi.fn()} ticket={ticket({ referredById: 'p1', payment: { amount: 0, paymentStatus: 'Pending', collectedAmount: 100 }, newPolicy: { totalPremium: 100, totalCommission: 100 } })} />);
    await waitFor(() => expect(screen.getByText(/No referral commission up to ₹100/)).toBeTruthy());
    expect(value('Commission (INR)')).toBe('0');
    expect(screen.queryByText('Mode of payment')).toBeNull();
    await waitFor(() => expect((screen.getByRole('checkbox', { name: 'Payment collected' }) as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText('Total Commission (INR)'), { target: { value: '400' } });
    await waitFor(() => expect(value('Commission (INR)')).toBe('80'));
    expect(screen.getByText('Mode of payment')).toBeTruthy();
  });
});
