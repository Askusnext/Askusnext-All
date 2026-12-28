// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { COMPANY_TYPES, CONTACT_PURPOSES, companyContactsApi, type CompanyContact } from '../src/api/companyContacts';
import CompanyContactsPage, { matches } from '../src/views/CompanyContactsPage';

let role = 'Employee';
vi.mock('../src/store', () => ({ useAppSelector: (f: (s: unknown) => unknown) => f({ auth: { user: { role } } }) }));
beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const praveen: CompanyContact = { id: '1', name: 'Praveen', role: 'Manager', company: 'Oriental Insurance', companyType: 'Insurance company', purposes: ['Quotation', 'Claims'], phone: '9876543210', altPhone: '1800118485', email: 'p@example.com', branch: 'Coimbatore', ourCode: null, notes: null, isActive: true, createdByName: 'Eve', updatedByName: null, updatedAt: '2026-12-28T05:00:00Z' };
const anita: CompanyContact = { ...praveen, id: '2', name: 'Anita', company: 'Digit', phone: '04222345678', altPhone: null, isActive: false };

it('uses the same lists as the server', () => {
  const server = readFileSync('../../backend/askus-api/src/company-contacts/company-contacts.entities.ts', 'utf8');
  for (const v of [...COMPANY_TYPES, ...CONTACT_PURPOSES]) expect(server).toContain(`'${v}'`);
});

it('finds a contact by words in any order or by any way of typing the phone', () => {
  for (const q of ['', 'oriental manager', 'claims coimb', '98765 43210', '+91 9876543210', '1800-118', 'claims 98765']) expect(matches(praveen, q), q).toBe(true);
  for (const q of ['digit', '99999', 'praveen digit']) expect(matches(praveen, q), q).toBe(false);
});

it('lists people to call, hides those who left until asked, and lets only an Admin delete', async () => {
  vi.spyOn(companyContactsApi, 'list').mockResolvedValue([anita, praveen]);
  role = 'Employee';
  const page = render(<CompanyContactsPage />);
  await screen.findByText('Praveen');
  expect(screen.queryByText('Anita')).toBeNull();
  expect(screen.getByRole('link', { name: /9876543210/ }).getAttribute('href')).toBe('tel:9876543210');
  expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toBe('https://wa.me/919876543210');
  expect(screen.queryByLabelText('Delete Praveen')).toBeNull();
  fireEvent.click(screen.getByLabelText('Show people no longer there'));
  expect(screen.getByText('Anita')).toBeTruthy();
  expect(screen.getAllByRole('link', { name: /WhatsApp/ })).toHaveLength(1); // none on a landline
  page.unmount();
  role = 'Admin';
  render(<CompanyContactsPage />);
  expect(await screen.findByLabelText('Delete Praveen')).toBeTruthy();
});

it('asks for every needed detail before adding, and saves an edit with all of it', async () => {
  vi.spyOn(companyContactsApi, 'list').mockResolvedValue([praveen]);
  const create = vi.spyOn(companyContactsApi, 'create');
  const update = vi.spyOn(companyContactsApi, 'update').mockResolvedValue(praveen);
  render(<CompanyContactsPage />);
  fireEvent.click(await screen.findByRole('button', { name: /Add contact/ }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Add contact' }));
  for (const t of ['Enter the name', 'Enter their role', 'Enter the company', 'Enter the phone number', 'Enter the email', 'Choose at least one']) await screen.findByText(t, {}, { timeout: 5000 });
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

  fireEvent.click(screen.getByLabelText('Edit Praveen'));
  fireEvent.click(await screen.findByLabelText('No longer there (left or moved)'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(update).toHaveBeenCalled(), { timeout: 5000 });
  expect(update.mock.calls[0]).toEqual(['1', { name: 'Praveen', role: 'Manager', company: 'Oriental Insurance', companyType: 'Insurance company', purposes: ['Quotation', 'Claims'], phone: '9876543210', altPhone: '1800118485', email: 'p@example.com', branch: 'Coimbatore', ourCode: null, notes: null, isActive: false }]);
}, 20_000);
