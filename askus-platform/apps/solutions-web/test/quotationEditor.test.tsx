import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuotationComparisonEditor from '../src/components/QuotationComparisonEditor';
import { api } from '../src/api/mockApi';
import type { Ticket } from '../src/types';

vi.mock('../src/store', () => ({ useAppSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { role: 'SuperAdmin' } } }) }));
vi.mock('../src/api/mockApi', () => ({ api: { saveQuotationComparison: vi.fn() } }));

afterEach(cleanup);
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

const chooseCover = (container: HTMLElement, row: number, cover: string) => {
  fireEvent.mouseDown(container.querySelectorAll('tbody tr')[row].querySelectorAll('td')[4].querySelector('.ant-select-selector')!);
  const options = [...document.querySelectorAll('.ant-select-dropdown')].at(-1)!.querySelectorAll('.ant-select-item-option');
  expect(options[0].textContent).toContain('Zero Depreciation');
  fireEvent.click([...options].find((o) => o.textContent === cover)!);
};

describe('internal quotes table', () => {
  it('starts on Zero Depreciation and drops the OD fields once Third Party is chosen', () => {
    const ticket = { id: 't1', insuranceDetails: { newCoverType: 'Third Party' } } as unknown as Ticket;
    const { container } = render(<QuotationComparisonEditor ticket={ticket} onSaved={vi.fn()} />);
    expect(container.querySelectorAll('.ant-select-selection-item[title="Zero Depreciation"]')).toHaveLength(4);
    expect(heads()).toContain('OD Premium (₹)');

    const inputs = () => container.querySelectorAll('tbody tr')[0].querySelectorAll('.ant-input-number').length;
    const before = inputs();
    chooseCover(container, 0, 'Third Party');
    expect(before - inputs()).toBe(5);
    expect(container.querySelectorAll('.ant-select-selection-item[title="Third Party"]')).toHaveLength(4);
    for (const h of ['IDV (₹)', 'Basic OD (₹)', 'OD Discount (%)', 'OD Premium (₹)', 'OD Comm. (%)']) expect(heads()).not.toContain(h);
    expect(heads()).toContain('TP Premium (₹)');
    expect(heads()).toContain('TP Comm. (%)');
  });

  it('opens a second sheet with the OD columns when the customer also wants a package policy', () => {
    const { container } = render(<QuotationComparisonEditor ticket={{ id: 't1' } as unknown as Ticket} onSaved={vi.fn()} />);
    expect(screen.queryByRole('checkbox', { name: /Package policy/ })).toBeNull();
    chooseCover(container, 0, 'Third Party');
    const tick = screen.getByRole('checkbox', { name: /Package policy/ });
    expect(screen.getAllByRole('table')).toHaveLength(1);
    fireEvent.click(tick);
    const [tp, pack] = screen.getAllByRole('table').map((t) => [...t.querySelectorAll('th')].map((h) => h.textContent));
    expect(tp).not.toContain('OD Premium (₹)');
    expect(pack).toContain('OD Premium (₹)');
    fireEvent.click(tick);
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });

  it('saves the same company in both sheets, but not twice in one', async () => {
    const row = (insurer: string, policyType: string) => ({ insurer, policyType, tpPremium: 1000 });
    const open = (rows: object[]) => render(<QuotationComparisonEditor ticket={{ id: 't1', quotationComparison: { ccGvw: '110', rows } } as unknown as Ticket} onSaved={vi.fn()} />);
    open([row('Acko', 'Third Party'), row('Acko', 'Third Party')]);
    fireEvent.click(screen.getByRole('button', { name: /Save quotations/ }));
    expect(api.saveQuotationComparison).not.toHaveBeenCalled();
    cleanup();
    open([row('Acko', 'Third Party'), row('Acko', 'Zero Depreciation')]);
    fireEvent.click(screen.getByRole('button', { name: /Save quotations/ }));
    await waitFor(() => expect(api.saveQuotationComparison).toHaveBeenCalledOnce());
  });

  it('shares the commission half and half when an Askus Partner referred the customer', () => {
    const quote = { insurer: 'Digit', policyType: 'Zero Depreciation', odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50 };
    render(<QuotationComparisonEditor ticket={{ id: 't1', referredById: 'p1', quotationComparison: { ccGvw: '110', rows: [quote] } } as unknown as Ticket} onSaved={vi.fn()} />);
    expect(screen.getByText('Auto ₹500')).toBeTruthy();
  });

  it('lets staff type the cashback, or switch it off for the whole quotation', async () => {
    const saveMock = vi.mocked(api.saveQuotationComparison);
    saveMock.mockClear();
    const quote = { insurer: 'Digit', policyType: 'Zero Depreciation', odPremium: 1000, tpPremium: 1000, odCommissionPct: 50, tpCommissionPct: 50 };
    render(<QuotationComparisonEditor ticket={{ id: 't1', quotationComparison: { ccGvw: '110', rows: [quote] } } as unknown as Ticket} onSaved={vi.fn()} />);
    const saveNow = () => fireEvent.click(screen.getByRole('button', { name: /Save quotations/ }));
    const amount = () => screen.getByLabelText('Customer discount Digit');
    const type = (v: string) => { fireEvent.change(amount(), { target: { value: v } }); fireEvent.blur(amount()); };
    expect(screen.getByText('Auto ₹600')).toBeTruthy();

    type('5000');
    saveNow();
    expect(saveMock).not.toHaveBeenCalled();

    type('200');
    saveNow();
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1));
    expect(saveMock.mock.calls[0][1].rows[0]).toMatchObject({ offer: 200, margin: 800, payable: 2160 });

    const tick = screen.getByRole('checkbox', { name: /Give cashback offer/ });
    fireEvent.click(tick);
    expect(screen.queryByLabelText('Customer discount Digit')).toBeNull();
    saveNow();
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
    expect(saveMock.mock.calls[1][1].rows[0]).toMatchObject({ offer: 0, noOffer: true, payable: 2360 });

    fireEvent.click(tick);
    expect((amount() as HTMLInputElement).value).toBe('200');
  });
});
