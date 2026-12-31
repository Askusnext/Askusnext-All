import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const useTickets = vi.hoisted(() => vi.fn(() => ({ data: { data: [], total: 0, page: 1, pageSize: 20 }, loading: false, refetch: () => undefined })));
vi.mock('../src/hooks', () => ({ useTickets }));
vi.mock('../src/store', () => ({ useAppSelector: (pick: (s: object) => unknown) => pick({ auth: { user: { role: 'Employee', permissions: ['tickets', 'timesheet'] } } }) }));
vi.mock('../src/views/PendingWorkPage', () => ({ default: () => 'the pending work' }));
vi.mock('../src/views/AttendancePage', () => ({ default: () => 'the attendance' }));
vi.mock('../src/api/api', () => ({ apiClient: {} }));
vi.mock('../src/api/activity', () => ({ activityApi: {} }));
vi.mock('../src/components/DeleteWorkItemButton', () => ({ default: () => null }));
vi.mock('../src/components/MonthlyExcelButton', () => ({ default: () => null }));
vi.mock('../src/components/NewWorkItemButton', () => ({ default: () => null }));
import TicketsPage from '../src/views/TicketsPage';

afterEach(cleanup);

it('asks for the list without closed work, says so, and searches for it by vehicle number', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
  render(<MemoryRouter><TicketsPage /></MemoryRouter>);
  expect(useTickets).toHaveBeenLastCalledWith(expect.objectContaining({ hideClosed: true, search: '', excludeType: 'DailyActivity' }));
  expect(screen.getByText(/Closed work items are not listed here/)).toBeTruthy();
  const box = screen.getByPlaceholderText(/Vehicle number/);
  fireEvent.change(box, { target: { value: 'TN 09 AB 1234' } });
  fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
  expect(useTickets).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'TN 09 AB 1234' }));
});

it('has Pending Work and Attendance as tabs after Support, each shown instead of the list', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
  render(<MemoryRouter initialEntries={['/tickets?type=PendingWork']}><TicketsPage /></MemoryRouter>);
  expect(screen.getByText('the pending work')).toBeTruthy();
  expect(screen.queryByPlaceholderText(/Vehicle number/)).toBeNull();
  expect(screen.getAllByRole('tab').slice(-3).map((t) => t.textContent!.replace(/^\S+ /, ''))).toEqual(['Support', 'Pending Work', 'Attendance']);
  fireEvent.click(screen.getByRole('tab', { name: /Attendance/ }));
  expect(screen.getByText('the attendance')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: /Support/ }));
  expect(screen.getByPlaceholderText(/Vehicle number/)).toBeTruthy();
  expect(useTickets).toHaveBeenLastCalledWith(expect.objectContaining({ ticketType: 'Support' }));
});
