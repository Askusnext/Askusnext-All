import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import dayjs from 'dayjs';
import CompanyPerformancePage from '../src/views/CompanyPerformancePage';
import { apiClient } from '../src/api/api';
import { companyReport } from './companyReport';

vi.mock('../src/api/api', () => ({ apiClient: { getCompanyPerformance: vi.fn(), addCompanyEntry: vi.fn(async () => ({})), deleteCompanyEntry: vi.fn(async () => ({ ok: true })) } }));
afterEach(cleanup);
const show = () => {
  vi.mocked(apiClient.getCompanyPerformance).mockResolvedValue(companyReport(dayjs().format('YYYY-MM')));
  render(<MemoryRouter><CompanyPerformancePage /></MemoryRouter>);
};

it('shows the profit, where the money went and who brought it in', async () => {
  show();
  expect((await screen.findAllByText('₹41,000')).length).toBeGreaterThan(1);
  expect(screen.getByRole('button', { name: /Office rent.*₹15,000/ })).toBeTruthy();
  expect(screen.getByText(/2 closed policies have no total commission/)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Collected from customers/ }).getAttribute('href')).toBe(`/collections?period=${dayjs().format('YYYY-MM')}`);
  fireEvent.click(screen.getByRole('button', { name: /Referral commission to partners/ }));
  fireEvent.click((await screen.findAllByText('Kumar')).at(-1)!);
  expect((await screen.findAllByRole('link', { name: 'TKT-0101' }))[0].getAttribute('href')).toBe('/tickets/t1');
}, 20_000);

it('adds an expense and loads the figures again', async () => {
  show();
  await screen.findAllByText('₹41,000');
  const before = vi.mocked(apiClient.getCompanyPerformance).mock.calls.length;
  fireEvent.click(screen.getByText('Add expense'));
  fireEvent.mouseDown(screen.getByLabelText('Spent on'));
  fireEvent.click(await screen.findByText('Advertisement', { selector: '.ant-select-item-option-content' }));
  fireEvent.change(screen.getByLabelText('Amount (₹)'), { target: { value: '1200' } });
  fireEvent.click(screen.getByText('Save'));
  await waitFor(() => expect(apiClient.addCompanyEntry).toHaveBeenCalledWith({ kind: 'OUT', entryDate: dayjs().format('YYYY-MM-DD'), category: 'Advertisement', amount: 1200, party: undefined, notes: undefined }));
  await waitFor(() => expect(vi.mocked(apiClient.getCompanyPerformance).mock.calls.length).toBe(before + 1));
}, 20_000);
