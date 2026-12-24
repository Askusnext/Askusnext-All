import { afterEach, expect, it, vi } from 'vitest';
import { daysToExpiry, policyExpiry } from '../src/lib/policyExpiry';

const old = { expiryDate: '2026-12-24' };
it('keeps the old expiry until the new policy has one', () => {
  expect(policyExpiry({ status: 'Open', policy: old, newPolicy: null })).toBe('2026-12-24');
  expect(policyExpiry({ status: 'Open', policy: old, newPolicy: { insurer: 'Acko' } })).toBe('2026-12-24');
  expect(policyExpiry({ status: 'Open', policy: old, newPolicy: { expiryDate: '2027-12-24' } })).toBe('2027-12-24');
});
it('uses the date fixed on closing, which may have been corrected since', () => {
  expect(policyExpiry({ status: 'Closed', policy: { expiryDate: '2027-12-31' }, newPolicy: { expiryDate: '2027-12-24' } })).toBe('2027-12-31');
});
it('is empty when no date is known', () => { expect(policyExpiry({ status: 'Open', policy: null })).toBe(''); });

afterEach(() => { vi.useRealTimers(); });
it('counts calendar days, whatever the time of day', () => {
  for (const hour of [0, 9, 23]) {
    vi.useFakeTimers({ now: new Date(2026, 11, 25, hour, 10) });
    expect(['2026-12-24', '2026-12-25', '2026-12-26', '2027-12-25'].map(daysToExpiry)).toEqual([-1, 0, 1, 365]);
  }
});
