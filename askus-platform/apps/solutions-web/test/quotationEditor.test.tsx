import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import QuotationComparisonEditor from '../src/components/QuotationComparisonEditor';
import type { Ticket } from '../src/types';

vi.mock('../src/store', () => ({ useAppSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { role: 'SuperAdmin' } } }) }));
vi.mock('../src/api/mockApi', () => ({ api: { saveQuotationComparison: vi.fn() } }));

afterEach(cleanup);
const heads = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

describe('internal quotes table', () => {
  it('starts on Zero Depreciation and drops the OD fields once Third Party is chosen', () => {
    const ticket = { id: 't1', insuranceDetails: { newCoverType: 'Third Party' } } as unknown as Ticket;
    const { container } = render(<QuotationComparisonEditor ticket={ticket} onSaved={vi.fn()} />);
    expect(container.querySelectorAll('.ant-select-selection-item[title="Zero Depreciation"]')).toHaveLength(4);
    expect(heads()).toContain('OD Premium (₹)');

    const inputs = () => container.querySelectorAll('tbody tr')[0].querySelectorAll('.ant-input-number').length;
    const before = inputs();
    for (let i = 0; i < 4; i++) {
      const cover = container.querySelectorAll('tbody tr')[i].querySelectorAll('td')[4].querySelector('.ant-select-selector')!;
      fireEvent.mouseDown(cover);
      const options = [...document.querySelectorAll('.ant-select-dropdown')].at(-1)!.querySelectorAll('.ant-select-item-option');
      expect(options[0].textContent).toContain('Zero Depreciation');
      fireEvent.click([...options].find((o) => o.textContent === 'Third Party')!);
      if (i === 0) expect(before - inputs()).toBe(5);
    }
    for (const h of ['IDV (₹)', 'Basic OD (₹)', 'OD Discount (%)', 'OD Premium (₹)', 'OD Comm. (%)']) expect(heads()).not.toContain(h);
    expect(heads()).toContain('TP Premium (₹)');
    expect(heads()).toContain('TP Comm. (%)');
  });
});
