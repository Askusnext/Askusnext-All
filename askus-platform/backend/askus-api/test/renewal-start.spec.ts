import { renewalStartDate } from '../src/solutions/renewal-calendar';
import { reminderDue } from '../src/solutions/renewal-reminder.service';

describe('renewal start date', () => {
  it('is one month (30 days) before the expiry', () => {
    expect(renewalStartDate('2027-12-15', '2026-12-19')).toBe('2027-11-15');
  });
  it('is today when the expiry is closer than that', () => {
    expect(renewalStartDate('2027-01-05', '2026-12-19')).toBe('2026-12-19');
  });
});

describe('the owner\'s reminder', () => {
  const at = (time: string) => new Date(`2027-12-01T${time}:00+05:30`);
  it('goes out every day from 30 days before, and on after the expiry', () => {
    expect([31, 30, 16, 8, 3, 0, -5].map((left) => reminderDue(left, at('11:00')))).toEqual([null, ...Array(6).fill('2027-12-01#1')]);
  });
  it('goes out twice in the last three days, and never at night', () => {
    expect([4, 3, 0, -1].map((left) => reminderDue(left, at('17:00')))).toEqual(['2027-12-01#1', '2027-12-01#2', '2027-12-01#2', '2027-12-01#1']);
    expect([reminderDue(5, at('09:00')), reminderDue(5, at('21:00'))]).toEqual([null, null]);
  });
});
