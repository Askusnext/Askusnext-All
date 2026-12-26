import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import EarningSlabPage from '../src/views/EarningSlabPage';
import { authFileUrl } from '../src/api/session';

vi.mock('../src/api/api', () => ({ apiClient: { getPartnerEarnings: vi.fn(async () => ({ title: 'Slab', intro: 'Refer', vehicles: [{ name: 'Taxi', detail: 'Cars', upTo: 2000 }], examples: [5], steps: ['One'], notes: ['Note'] })) } }));
vi.mock('../src/api/session', () => ({ STAFF_KEYS: {}, authFileUrl: vi.fn(async () => 'blob:x') }));
afterEach(cleanup);

it('shows the bonus and monthly examples, and downloads the PDF', async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  render(<EarningSlabPage />);
  expect(await screen.findByText('₹2,000')).toBeTruthy();
  expect(screen.getByText('Up to ₹10,000')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Download PDF/ }));
  await waitFor(() => expect(click).toHaveBeenCalled());
  expect(authFileUrl).toHaveBeenCalledWith({}, '/partner-earnings.pdf');
});
