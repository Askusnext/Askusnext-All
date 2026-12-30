import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import weekday from 'dayjs/plugin/weekday';
import localeData from 'dayjs/plugin/localeData';
import { addMonths, dateParts, daysIn } from '../src/lib/calendarDates';

const api = vi.hoisted(() => ({ myEvents: vi.fn(), teams: vi.fn(), orgView: vi.fn() }));
vi.mock('../src/api/calendar', async (original) => ({ ...(await original<typeof import('../src/api/calendar')>()), calendarApi: api }));
vi.mock('../src/store', () => ({ useAppSelector: () => ({ id: 'admin', name: 'Admin', role: 'SuperAdmin' }) }));
vi.mock('../src/views/CalendarPage', () => ({ default: () => null }));
import UnifiedCalendarPage from '../src/views/UnifiedCalendarPage';

// The test runner loads a second copy of dayjs, without the plugins antd adds to its own.
dayjs.extend(weekday); dayjs.extend(localeData);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00+05:30') });
  api.myEvents.mockReset().mockResolvedValue({ providers: { google: { configured: false }, microsoft: { configured: false } }, connections: [], days: [], cells: {} });
  api.teams.mockResolvedValue({ teams: [], staff: [] });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps to the end of a shorter month and cuts a year into parts the server accepts', () => {
  expect([addMonths('2026-12-30', 1), addMonths('2027-01-31', 1), addMonths('2026-12-30', 12), addMonths('2027-01-15', -1)]).toEqual(['2027-01-30', '2027-02-28', '2027-12-30', '2026-12-15']);
  const parts = dateParts('2026-12-28', '2028-01-02');
  expect(parts[0][0]).toBe('2026-12-28');
  expect(parts.at(-1)![1]).toBe('2028-01-02');
  expect(parts.every(([a, b]) => daysIn(a, b) <= 62)).toBe(true);
  expect(parts.reduce((n, [a, b]) => n + daysIn(a, b), 0)).toBe(daysIn('2026-12-28', '2028-01-02'));
});

const last = (from: string, to: string) => waitFor(() => expect(api.myEvents).toHaveBeenLastCalledWith(from, to));
const go = async (label: string) => { fireEvent.click(await screen.findByRole('button', { name: /Go to/ })); fireEvent.click(await screen.findByText(label)); };

it('goes to next month and next year, showing the whole month', async () => {
  render(<UnifiedCalendarPage />);
  await last('2026-12-28', '2027-01-03');
  await go('Next month');
  expect(await screen.findByText('January 2027')).toBeTruthy();
  await last('2026-12-28', '2027-01-31');
  await go('Next year');
  expect(await screen.findByText('January 2028')).toBeTruthy();
});

it('goes to a typed date, and shows custom dates that move by their own length', async () => {
  render(<UnifiedCalendarPage />);
  const type = (el: Element, v: string) => { fireEvent.mouseDown(el); fireEvent.change(el, { target: { value: v } }); fireEvent.keyDown(el, { key: 'Enter', code: 'Enter', keyCode: 13 }); };
  type(await screen.findByLabelText('Go to date'), '16/12/2027');
  await last('2027-12-13', '2027-12-19');
  fireEvent.click(screen.getByText('Custom'));
  expect(await screen.findByText('Mon, 13 Dec – Sun, 19 Dec 2027')).toBeTruthy();
  const input = document.querySelector('.ant-picker-range input')!;
  fireEvent.mouseDown(input); fireEvent.click(input); fireEvent.focus(input);
  const day = async (d: string) => fireEvent.click(await waitFor(() => { const c = document.querySelector(`.ant-picker-range-wrapper td[title="${d}"]`); if (!c) throw new Error(`no ${d}`); return c; }));
  await day('2027-12-01');
  await day('2027-12-10');
  await last('2027-11-29', '2027-12-12');
  fireEvent.click(screen.getByRole('button', { name: 'Later' }));
  expect(await screen.findByText('Sat, 11 Dec – Mon, 20 Dec 2027')).toBeTruthy();
});
