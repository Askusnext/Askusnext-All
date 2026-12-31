import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Modal } from 'antd';

const mocks = vi.hoisted(() => ({ mine: vi.fn(), followUp: vi.fn(), updateTicketStatus: vi.fn(), today: vi.fn(), checkIn: vi.fn(), checkOut: vi.fn(), me: vi.fn(), sheet: vi.fn() }));
vi.mock('../src/api/pendingWork', () => ({ pendingWorkApi: { mine: mocks.mine, followUp: mocks.followUp } }));
vi.mock('../src/api/api', () => ({ default: { updateTicketStatus: mocks.updateTicketStatus, getTimesheet: mocks.sheet } }));
vi.mock('../src/api/leave', () => ({ leaveApi: { today: mocks.today, checkIn: mocks.checkIn, checkOut: mocks.checkOut } }));
vi.mock('../src/api/attendance', () => ({ attendanceApi: { me: mocks.me } }));
vi.mock('../src/lib/location', () => ({ ATTENDANCE_CHANGED: 'att', getFix: async () => ({ lat: 1, lng: 2 }) }));
import DailyWorkPopup from '../src/components/DailyWorkPopup';
import PendingWorkPage from '../src/views/PendingWorkPage';
import { NAV_ITEMS, canOpen, menuItems } from '../src/access';

const item = (id: string, more = {}) => ({ id, ticketNumber: `TKT-${id}`, title: `Job ${id}`, ticketType: 'General', status: 'Open', priority: 'Medium', customer: 'Mani', mobile: '9000000001', vehicle: null, vehicleName: null, insurer: null,
  expiry: null, newExpiry: null, dueDate: null, notes: null, createdAt: '2026-12-26T05:00:00Z', blocker: null, ...more });
const follow = { id: 'f1', vehicle: 'TN40P2156', customer: 'Kala', mobile: '9000000002', insurer: 'Digit', expiry: '2027-01-05', partner: 'Raj', openId: 't9', handledBy: null, done: false };
const work = (more = {}) => ({ day: '2026-12-31', canComplete: true, toClose: [], items: [item('1'), item('2', { status: 'InProgress', ticketType: 'Insurance', vehicle: 'TN01AB1234', blocker: 'Payment pending: ₹600 remaining.' })], followUps: [follow], ...more });

/** A week's timesheet, all filled in. */
const week = (monday: string) => Array.from({ length: 7 }, (_, i) => ({ date: new Date(Date.parse(monday) + i * 86_400_000).toISOString().slice(0, 10), status: 'Present', hours: 8 }));

beforeEach(() => {
  mocks.sheet.mockReset().mockImplementation(async (monday: string) => [{ userId: 'u1', entries: week(monday) }]);
  vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://x');
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
  const kept = new Map<string, string>(); // this Node has a localStorage of its own that does not work without a file
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  mocks.mine.mockReset().mockResolvedValue(work());
  mocks.followUp.mockReset().mockResolvedValue({});
  mocks.updateTicketStatus.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { Modal.destroyAll(); cleanup(); vi.unstubAllEnvs(); vi.useRealTimers(); });

const popup = (userId = 'u1', attendance = false) => render(<MemoryRouter><DailyWorkPopup userId={userId} name="Nivetha" work attendance={attendance} /></MemoryRouter>);

it('opens with all the details, every time, until it is hidden for the day', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00+05:30') });
  popup();
  const box = await screen.findByRole('dialog');
  for (const text of ['Pending work', 'Insurance follow-ups for today', 'Open work items assigned to you']) expect(within(box).getByText(text)).toBeTruthy();
  expect(box.textContent).toMatch(/TN40P2156.*Kala · 9000000002.*Expires 05\/01\/2027 \(5d left\).*Digit · referred by Raj/);
  expect(box.textContent).toMatch(/TN01AB1234.*Still to do: Payment pending/);
  expect([...box.querySelectorAll('li')].map((li) => li.querySelectorAll('.pw-line').length)).toEqual([2, 2, 2]); // two lines each
  expect(within(box).getAllByRole('checkbox')).toHaveLength(1); // only "don't show again": work is ticked on the page
  fireEvent.click(within(box).getByText('Close').closest('button')!);
  cleanup();

  popup(); // opened again the same day
  fireEvent.click(await screen.findByLabelText(/Don't show this again today/));
  fireEvent.click(screen.getByText('Close').closest('button')!);
  cleanup();
  mocks.mine.mockClear();
  popup();
  expect(mocks.mine).not.toHaveBeenCalled();
  cleanup();
  popup('u2'); // someone else on the same computer
  expect(await screen.findByRole('dialog')).toBeTruthy();
  cleanup();
  vi.setSystemTime(new Date('2027-01-01T00:10:00+05:30')); // the next day in India
  popup();
  expect(await screen.findByRole('dialog')).toBeTruthy();
});

it('stays away when nothing is left to do', async () => {
  mocks.mine.mockResolvedValue({ day: '2026-12-31', canComplete: true, toClose: [], items: [], followUps: [{ ...follow, done: true }] });
  popup();
  await waitFor(() => expect(mocks.mine).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole('dialog')).toBeNull();
});

const state = (more = {}) => ({ status: null, canCheckIn: true, canCheckOut: false, shiftEnd: '18:15', ...more });
const checkedIn = state({ status: 'Present', canCheckIn: false, canCheckOut: true });
const button = (name: string) => screen.queryByRole('button', { name: new RegExp(name) });

it('asks for check-in, then offers only check-out, then nothing', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00+05:30') });
  mocks.me.mockResolvedValue({ consentVersion: '2', consented: true });
  mocks.today.mockResolvedValue(state());
  mocks.checkIn.mockImplementation(async () => { mocks.today.mockResolvedValue(checkedIn); });
  mocks.checkOut.mockImplementation(async () => { mocks.today.mockResolvedValue(state({ status: 'Present', canCheckIn: false })); });
  popup('u1', true);
  expect(await screen.findByText('You have not checked in today')).toBeTruthy();
  expect(button('Check out')).toBeNull();
  await waitFor(() => expect((button('Check in') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button('Check in')!);
  await waitFor(() => expect(button('Check out')).toBeTruthy());
  expect(button('Check in')).toBeNull();
  await waitFor(() => expect(button('Check out')!.className).not.toContain('loading'));
  fireEvent.click(button('Check out')!);
  await waitFor(() => expect(button('Check out')).toBeNull());
  expect(button('Check in')).toBeNull();
  expect(screen.getByText('Pending work')).toBeTruthy(); // the work stays
});

it('still asks for attendance when the work is hidden: check-in, or check-out once the shift is over', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00+05:30') });
  localStorage.setItem('askus_daily_work_hidden', 'u1:2026-12-31');
  mocks.me.mockResolvedValue({ consentVersion: '2', consented: true });
  const opens = async (t: object, yes: boolean) => {
    mocks.today.mockReset().mockResolvedValue(t);
    popup('u1', true);
    if (yes) expect((await screen.findByRole('dialog')).textContent).not.toContain('Pending work');
    else { await waitFor(() => expect(mocks.today).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 50)); expect(screen.queryByRole('dialog')).toBeNull(); }
    cleanup();
  };
  await opens(state(), true);
  await opens(state({ status: 'WeekOff' }), false);
  await opens(checkedIn, false);
  vi.setSystemTime(new Date('2026-12-31T18:20:00+05:30'));
  await opens(checkedIn, true);
  await opens(state({ status: 'Present', canCheckIn: false }), false);
  expect(mocks.mine).not.toHaveBeenCalled();
});

const page = () => render(<MemoryRouter><PendingWorkPage /></MemoryRouter>);

it('never asks about the day before: left open overnight, it shows the new day only', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T18:20:00+05:30') });
  mocks.me.mockResolvedValue({ consentVersion: '2', consented: true });
  mocks.mine.mockResolvedValue(work({ items: [], followUps: [] }));
  mocks.today.mockResolvedValue(checkedIn);
  popup('u1', true);
  expect(await screen.findByText(/Your shift is over/)).toBeTruthy(); // and never checked out
  vi.setSystemTime(new Date('2027-01-01T09:00:00+05:30'));
  mocks.today.mockResolvedValue(state());
  fireEvent.focus(window);
  expect(await screen.findByText('You have not checked in today')).toBeTruthy();
  expect(button('Check out')).toBeNull();
  vi.setSystemTime(new Date('2027-01-02T09:00:00+05:30')); // not checked in either, and now a day off
  mocks.today.mockResolvedValue(state({ status: 'WeekOff' }));
  fireEvent.focus(window);
  await waitFor(() => expect(button('Check in')).toBeNull());
});

it('asks for check-in at the next check when attendance could not be read on opening', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-12-31T10:00:00+05:30') });
  mocks.me.mockResolvedValue({ consentVersion: '2', consented: true });
  mocks.mine.mockResolvedValue(work({ items: [], followUps: [] }));
  mocks.today.mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(state());
  popup('u1', true);
  await vi.waitFor(() => expect(mocks.today).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole('dialog')).toBeNull();
  vi.advanceTimersByTime(5 * 60_000);
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.getByText('You have not checked in today')).toBeTruthy();
});

it('reminds about today\'s timesheet until it is filled in, on working days only', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00+05:30') });
  mocks.mine.mockResolvedValue(work({ items: [], followUps: [] }));
  mocks.today.mockResolvedValue(checkedIn);
  const sheet = (entries: object[]) => mocks.sheet.mockResolvedValue([{ userId: 'someone', entries: week('2026-12-28') }, { userId: 'u1', entries }]);
  const asks = async (yes: boolean) => {
    cleanup();
    popup('u1', true);
    if (yes) expect(await screen.findByText("You have not filled in today's timesheet")).toBeTruthy();
    else { await new Promise((r) => setTimeout(r, 50)); expect(screen.queryByRole('dialog')).toBeNull(); }
  };
  sheet([{ date: '2026-12-30', status: 'Present', hours: 8 }]); // yesterday's does not count
  await asks(true);
  expect(mocks.sheet).toHaveBeenLastCalledWith('2026-12-28');
  sheet([{ date: '2026-12-31', status: 'Present', hours: 0 }]);
  await asks(true);
  sheet([{ date: '2026-12-31', status: 'Present', hours: 8 }]);
  await asks(false);
  sheet([{ date: '2026-12-31', status: 'Leave', hours: 0 }]);
  await asks(false);
  sheet([]);
  mocks.today.mockResolvedValue(state({ status: 'Holiday' }));
  await asks(false);
});

it('completes a ticked work item, and it leaves the list', async () => {
  page();
  fireEvent.click(await screen.findByLabelText('Completed: TKT-1'));
  mocks.mine.mockResolvedValue(work({ items: [] }));
  fireEvent.click((await screen.findByText('Completed', { selector: '.ant-modal-confirm-btns span' })).closest('button')!);
  await waitFor(() => expect(mocks.updateTicketStatus).toHaveBeenCalledWith('1', 'Resolved', 'Completed', undefined, undefined));
  await waitFor(() => expect(screen.queryByLabelText('Completed: TKT-1')).toBeNull());
});

it('lets a partner tick follow-ups but not the work the Askus team completes', async () => {
  mocks.mine.mockResolvedValue(work({ canComplete: false }));
  page();
  expect(await screen.findByText('Your open work items')).toBeTruthy();
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
});

it('drops work completed elsewhere by itself', async () => {
  page();
  await screen.findByLabelText('Completed: TKT-1');
  mocks.mine.mockResolvedValue(work({ items: [] }));
  fireEvent(window, new Event('focus'));
  await waitFor(() => expect(screen.queryByText('TKT-1')).toBeNull());
});

it('says what is left instead of completing work that is not finished', async () => {
  page();
  fireEvent.click(await screen.findByLabelText('Completed: TKT-2'));
  expect(await screen.findByText('TN01AB1234 cannot be completed yet')).toBeTruthy();
  expect(mocks.updateTicketStatus).not.toHaveBeenCalled();
});

it('ticks a follow-up off for today, and can put it back', async () => {
  page();
  const box = await screen.findByLabelText('Completed: TN40P2156');
  mocks.mine.mockResolvedValue(work({ followUps: [{ ...follow, done: true }] }));
  fireEvent.click(box);
  expect(await screen.findByText('Followed up today')).toBeTruthy();
  expect(mocks.followUp).toHaveBeenLastCalledWith('f1', true);
  await waitFor(() => expect((screen.getByLabelText('Completed: TN40P2156') as HTMLInputElement).disabled).toBe(false));
  fireEvent.click(screen.getByLabelText('Completed: TN40P2156'));
  await waitFor(() => expect(mocks.followUp).toHaveBeenLastCalledWith('f1', false));
});

it('gives an Admin the resolved work to close, asking what closing needs', async () => {
  const done = { status: 'Resolved', resolvedAt: '2026-12-28T05:00:00Z', assignedTo: 'Ravi' };
  mocks.mine.mockResolvedValue(work({ items: [], followUps: [], toClose: [item('7', done), item('8', { ...done, ticketType: 'Insurance', vehicle: 'TN01AB9999', blocker: 'Fill in the New Policy Details' }), item('9', { ...done, ticketType: 'Loans' })] }));
  page();
  expect(await screen.findByText('Resolved: waiting for you to close')).toBeTruthy();
  expect(document.body.textContent).toMatch(/TKT-7.*Resolved 3 days ago.*Handled by Ravi/);
  fireEvent.click(screen.getByLabelText('Completed: TKT-8'));
  expect(await screen.findByText('TN01AB9999 cannot be closed yet')).toBeTruthy();
  Modal.destroyAll();
  fireEvent.click(screen.getByLabelText('Completed: TKT-7'));
  fireEvent.click((await screen.findByText('Close ticket')).closest('button')!);
  await waitFor(() => expect(mocks.updateTicketStatus).toHaveBeenCalledWith('7', 'Closed', 'Closed', undefined, undefined));
  await waitFor(() => expect((screen.getByLabelText('Completed: TKT-9') as HTMLInputElement).disabled).toBe(false));
  Modal.destroyAll();
  fireEvent.click(screen.getByLabelText('Completed: TKT-9'));
  expect(await screen.findByText('Close TKT-9')).toBeTruthy(); // the closing form, with its cashback questions
});

it('is in Work Items, and in the side menu only for people without that page', () => {
  const menu = (permissions: string[]) => menuItems({ role: 'Employee', permissions }).map((i) => i.to);
  expect(menu(['tickets', 'timesheet'])).toContain('/attendance');
  expect(menu(['tickets', 'timesheet'])).not.toContain('/pending-work');
  expect(menu(['timesheet'])).toContain('/attendance');
});

it('is for everyone who works on tickets, Askus Partners too', () => {
  const nav = NAV_ITEMS.find((i) => i.to === '/pending-work')!;
  const may = (role: string, permissions: string[]) => canOpen({ role: role as never, permissions }, nav);
  expect([may('SuperAdmin', []), may('Admin', []), may('Employee', ['tickets']), may('Employee', []), may('Agent', ['tickets'])]).toEqual([true, true, true, false, true]);
});
