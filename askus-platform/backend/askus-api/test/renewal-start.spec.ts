import { renewalStartDate } from '../src/solutions/renewal-calendar';

describe('renewal start date', () => {
  it('is one month (30 days) before the expiry', () => {
    expect(renewalStartDate('2027-12-15', '2026-12-19')).toBe('2027-11-15');
  });
  it('is today when the expiry is closer than that', () => {
    expect(renewalStartDate('2027-01-05', '2026-12-19')).toBe('2026-12-19');
  });
});
