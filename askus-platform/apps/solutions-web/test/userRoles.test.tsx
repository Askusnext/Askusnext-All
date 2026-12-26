import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import UserManagementPage from '../src/views/UserManagementPage';
import { userApi } from '../src/api/mockApi';

const person = { id: 'u1', name: 'Guna Raj', firstName: 'Guna', lastName: 'Raj', email: 'g@example.test', mobile: '+919000000001', role: 'Agent', partnerCategory: 'FREELANCER', permissions: [], isActive: true, approvalStatus: 'APPROVED' };
vi.mock('../src/store', () => ({ useAppSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { role: 'Admin' } } }) }));
vi.mock('../src/api/presence', () => ({ presenceApi: { admins: vi.fn(async () => []) } }));
vi.mock('../src/api/mockApi', () => ({ SUPER_ADMIN_EMAIL: 'x', userApi: { list: vi.fn(async () => [person]), update: vi.fn(async () => ({})), setPermissions: vi.fn(async () => ({})) } }));
afterEach(cleanup);

it('turns a freelancer into an Askus Partner with targets', async () => {
  render(<UserManagementPage />);
  await screen.findByText('Askus Partner - Freelancer');
  expect(screen.getByText('No target')).toBeTruthy();
  fireEvent.click(document.querySelector('.anticon-edit')!.closest('button')!);
  expect(await screen.findByText('No commitment:')).toBeTruthy();
  fireEvent.mouseDown(screen.getByLabelText('Role'));
  fireEvent.click(await screen.findByText('Askus Partner', { selector: '.ant-select-item-option-content' }));
  expect(await screen.findByText('Must achieve the monthly targets.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Years of experience'), { target: { value: '4' } });
  fireEvent.click(document.querySelector('.ant-modal-footer .ant-btn-primary')!);
  await waitFor(() => expect(userApi.update).toHaveBeenCalledWith('u1', expect.objectContaining({ role: 'Agent', partnerCategory: 'EXPERIENCED', experienceYears: 4 })));
}, 20_000);
