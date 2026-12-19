/** The monthly tickets: which month a task opens in, and that the key is stable. No database needed. */
import { dueMonth, monthLabel, RECURRING_TASKS, recurringKey } from '../src/solutions/recurring-tickets';

const task = { firstMonth: '2027-01', months: 12 };

describe('when a monthly task opens', () => {
  it('does not open before its first month', () => {
    expect(dueMonth(task, '2026-12-19')).toBeNull();
    expect(dueMonth(task, '2026-12-31')).toBeNull();
  });
  it('opens in each of its months, on any day of that month', () => {
    expect(dueMonth(task, '2027-01-01')).toBe('2027-01');
    expect(dueMonth(task, '2027-06-17')).toBe('2027-06');
    expect(dueMonth(task, '2027-12-31')).toBe('2027-12');
  });
  it('stops after twelve months', () => {
    expect(dueMonth(task, '2028-01-01')).toBeNull();
  });
  it('gives the same key for the same month, and a different one for the next', () => {
    const t = RECURRING_TASKS[0];
    expect(recurringKey(t, '2027-03')).toBe(recurringKey(t, '2027-03'));
    expect(recurringKey(t, '2027-03')).not.toBe(recurringKey(t, '2027-04'));
  });
  it('names the month for the title', () => {
    expect(monthLabel('2027-01')).toBe('January 2027');
  });
  it('is set for Nivetha, from January 2027 for 12 months', () => {
    expect(RECURRING_TASKS[0]).toMatchObject({ assigneeFirstName: 'Nivetha', firstMonth: '2027-01', months: 12 });
  });
});
