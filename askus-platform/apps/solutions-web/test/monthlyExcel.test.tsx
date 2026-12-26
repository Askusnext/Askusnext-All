import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import dayjs from 'dayjs';
import MonthlyExcelButton from '../src/components/MonthlyExcelButton';
import { authFileUrl } from '../src/api/session';

vi.mock('../src/api/session', () => ({ STAFF_KEYS: {}, authFileUrl: vi.fn(async () => 'blob:x') }));
afterEach(cleanup);

it('downloads the chosen report for the month', async () => {
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
  const month = dayjs().format('YYYY-MM');
  const go = async (n: number) => { fireEvent.click(await screen.findByRole('button', { name: 'Download' })); await waitFor(() => expect(saved).toHaveLength(n)); cleanup(); };
  render(<MonthlyExcelButton report="staff-work" title="My work in" label="Work report" />);
  fireEvent.click(screen.getByRole('button', { name: /Work report/ }));
  await go(1);
  render(<MonthlyExcelButton />);
  fireEvent.click(screen.getByRole('button', { name: /Excel report/ }));
  await go(2);
  expect(vi.mocked(authFileUrl).mock.calls.map((c) => c[1])).toEqual([`/reports/staff-work.xlsx?month=${month}`, `/reports/work-items.xlsx?month=${month}`]);
  expect(saved).toEqual([`work-report-${month}.xlsx`, `work-items-${month}.xlsx`]);
});
