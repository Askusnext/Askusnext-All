import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import QuotationLetterpad from '../src/components/QuotationLetterpad';

afterEach(cleanup);
const row = (insurer: string, policyType: string, payable: number) => ({ insurer, policyType, policyAmount: payable, payable, tpPremium: payable });

it('puts Third Party and package quotes under their own titles, each paying for its own row', () => {
  const onPay = vi.fn().mockResolvedValue(undefined);
  const rows = [row('Acko', 'Zero Depreciation', 1945), row('Acko', 'Third Party', 835)];
  const { container } = render(<QuotationLetterpad data={{ rows, gateway: true } as never} onPay={onPay} />);
  expect([...container.querySelectorAll('.ql-group')].map((h) => h.textContent)).toEqual(['Third Party policy', 'Package policy (own damage + third party)']);
  fireEvent.click(screen.getByRole('button', { name: /Pay ₹835 Now/ }));
  expect(onPay).toHaveBeenCalledWith(1);
});

it('has no titles when every quote is of one kind', () => {
  const { container } = render(<QuotationLetterpad data={{ rows: [row('Acko', 'Third Party', 835), row('Digit', 'Third Party', 900)] } as never} />);
  expect(container.querySelector('.ql-group')).toBeNull();
});
