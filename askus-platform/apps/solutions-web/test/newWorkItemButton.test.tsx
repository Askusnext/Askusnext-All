import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import NewWorkItemButton from '../src/components/NewWorkItemButton';

const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

it('offers Support once, with endorsements and claims chosen inside its form', async () => {
  render(<NewWorkItemButton />);
  fireEvent.click(screen.getByRole('button', { name: /New work item/ }));
  const items = (await screen.findAllByRole('menuitem')).map((e) => e.textContent);
  expect(items).toEqual(['Insurance', 'Credit Card', 'Loans', 'Daily Activity', 'General', 'Support']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Support' }));
  expect(navigate).toHaveBeenCalledWith('/tickets/new?type=Support');
});
