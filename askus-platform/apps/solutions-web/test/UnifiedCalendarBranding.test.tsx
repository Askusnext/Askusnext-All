import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  myEvents: vi.fn(), teams: vi.fn(), orgView: vi.fn(), setMember: vi.fn(),
}));

vi.mock('../src/api/calendar', async (original) => ({
  ...(await original<typeof import('../src/api/calendar')>()),
  calendarApi: api,
}));
vi.mock('../src/store', () => ({
  useAppSelector: () => ({ id: 'admin', name: 'Admin', role: 'SuperAdmin' }),
}));
vi.mock('../src/views/CalendarPage', () => ({ default: () => null }));

import UnifiedCalendarPage from '../src/views/UnifiedCalendarPage';
import { addDays } from '../src/lib/calendarDates';
import { parseRenewalTitle } from '../src/lib/renewalTitle';

beforeEach(() => {
  vi.resetAllMocks();
  api.myEvents.mockResolvedValue({
    providers: { google: { configured: false }, microsoft: { configured: false } },
    connections: [], days: [], cells: {},
  });
  api.teams.mockResolvedValue({
    teams: [{ team: 'Alphaa Loans', members: [] }],
    staff: [{ userId: 'staff-1', name: 'Sample person', role: 'Employee' }],
  });
  api.orgView.mockResolvedValue({
    days: [],
    rows: [{ userId: 'staff-1', employeeName: 'Sample person', role: 'Employee', teams: ['Alphaa Insurance', 'Alphaa Loans'], now: 'offline', cells: {} }],
  });
  api.setMember.mockResolvedValue({
    teams: [{ team: 'Alphaa Loans', members: [{ userId: 'staff-1', name: 'Sample person', role: 'Employee' }] }],
    staff: [],
  });
});
afterEach(cleanup);

describe('rebranded calendar teams', () => {
  it('displays the new brands while retaining the stored team value for filtering', async () => {
    const user = userEvent.setup();
    render(<UnifiedCalendarPage />);
    await user.click(screen.getByRole('tab', { name: 'Organisation view' }));
    expect(await screen.findByText('Employee · Askus Insurance, Askus Financial Services')).toBeTruthy();
    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByText('Askus Insurance', { selector: '.ant-select-item-option-content' }));
    await waitFor(() => expect(api.orgView).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), 'Alphaa Insurance'));
  });

  it('shows the new team name without changing membership request identifiers', async () => {
    const user = userEvent.setup();
    render(<UnifiedCalendarPage />);
    await user.click(screen.getByRole('tab', { name: 'Teams' }));
    expect(await screen.findByText('Askus Financial Services')).toBeTruthy();
    expect(screen.queryByText('Alphaa Loans')).toBeNull();
    await user.click(screen.getByRole('combobox'));
    await user.click(screen.getByText('Sample person (Employee)', { selector: '.ant-select-item-option-content' }));
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.setMember).toHaveBeenCalledWith('Alphaa Loans', 'staff-1', true));
  });
});

describe('renewals on the calendar', () => {
  it('shows only the vehicle number, and the rest when it is clicked', async () => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const meeting = { id: 'm1', title: 'Start renewal (policy expires 26/12/2027): TN40AC7434 — GARUDAN CONSTRUCTION BLOCKS', start: `${day}T10:00:00+05:30`, end: `${day}T10:30:00+05:30`,
      source: 'manual', private: false, ownerId: 'admin', attendees: [], editable: false, meetingLink: null, recurring: false };
    api.myEvents.mockResolvedValue({
      providers: { google: { configured: false }, microsoft: { configured: false } }, connections: [], days: Array.from({ length: 7 }, (_, i) => addDays(day, i)),
      cells: { [day]: { leave: null, status: null, meetings: [meeting, { ...meeting, id: 'm2', title: 'Office: weekly — review' }] } },
    });
    const user = userEvent.setup();
    render(<UnifiedCalendarPage />);
    const block = (await screen.findByText('TN40AC7434', {}, { timeout: 5000 })).closest('button')!;
    expect(block.textContent).toBe('TN40AC7434');
    expect(screen.queryByText(/GARUDAN/)).toBeNull();
    expect(screen.getByText(/10:00 Office: weekly — review/)).toBeTruthy(); // other meetings read as before
    await user.click(block);
    expect(block.textContent).toMatch(/GARUDAN CONSTRUCTION BLOCKS.*Start renewal · 10:00.*Policy expires 26\/12\/2027/);
    expect(screen.queryByRole('dialog')).toBeNull(); // the day itself did not open
    await user.click(block);
    expect(screen.queryByText(/GARUDAN/)).toBeNull();
    // The whole day's list: the vehicle number heads the card, the rest is under it.
    await user.click(block.closest('.cal-day')!);
    const cards = [...(await screen.findByRole('dialog')).querySelectorAll('.ant-card')];
    expect(cards[0].querySelector('.ant-card-head-title')!.textContent!.trim()).toBe('TN40AC7434');
    expect(cards[0].querySelector('.ant-card-body')!.textContent).toMatch(/^GARUDAN CONSTRUCTION BLOCKS.*Start renewal · Policy expires 26\/12\/2027.*10:00/);
    expect(cards[1].querySelector('.ant-card-head-title')!.textContent).toContain('Office: weekly — review');
  });

  it('knows every renewal title the server writes', () => {
    expect(parseRenewalTitle('Renewal follow-up (policy expires 01/02/2027): TN01AB1234 — Mani')).toEqual({ what: 'Renewal follow-up', expires: '01/02/2027', vehicle: 'TN01AB1234', customer: 'Mani' });
    expect(parseRenewalTitle('Renewal due: TN01AB1234 — Mani')).toEqual({ what: 'Renewal due', expires: null, vehicle: 'TN01AB1234', customer: 'Mani' });
    expect(parseRenewalTitle('Busy')).toBeNull();
  });
});
