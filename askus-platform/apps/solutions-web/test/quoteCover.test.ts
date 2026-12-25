import { describe, expect, it } from 'vitest';
import { bookedViaPatch, calcQuote, changeCover, coverPatch, hidesField, toCurrentRow } from '../src/lib/quotes';
import type { QuoteRow } from '../src/types';

const row: QuoteRow = {
  insurer: 'Oriental', policyType: 'Zero Depreciation', idv: 50000, basicOd: 2000, odDiscount: 50, odPremium: 1000, odCommissionPct: 20,
  tpPremium: 1000, tpCommissionPct: 10,
  addons: [{ label: 'Consumables', amount: 100, side: 'OD' }, { label: 'PA Owner Driver', amount: 50, side: 'TP' }],
};

describe('Third Party quotes', () => {
  it('clears the own-damage figures, so only TP counts in the totals', () => {
    const tp = { ...row, ...coverPatch(row, 'Third Party') };
    expect(tp.addons).toEqual([row.addons![1]]);
    expect(calcQuote(tp)).toMatchObject({ idv: undefined, odPremium: undefined, tpPremium: 1000, policyAmount: 1180, commission: 100 });
  });

  it('hides own-damage fields only for Third Party, and keeps TP fields', () => {
    const tp = { ...row, ...coverPatch(row, 'Third Party') };
    for (const k of ['idv', 'basicOd', 'odDiscount', 'odPremium', 'odCommissionPct']) {
      expect(hidesField(tp, k)).toBe(true);
      expect(hidesField({ insurer: '', policyType: 'Zero Depreciation' }, k)).toBe(false);
    }
    expect(hidesField(tp, 'tpPremium')).toBe(false);
    expect(hidesField(tp, 'tpCommissionPct')).toBe(false);
  });

  it('still shows an OD figure an older Third Party quote was saved with', () => {
    expect(hidesField({ ...row, policyType: 'Third Party' }, 'odPremium')).toBe(false);
  });

  it('changes nothing else for any other cover', () => {
    expect(coverPatch(row, 'Comprehensive')).toEqual({ policyType: 'Comprehensive' });
  });
});

describe('PB Partners activity points', () => {
  const via = 'PB Partners - Activity Points';
  it('pays 10 rupees a point less 2% TDS, whatever the premium', () => {
    const r = { ...row, ...bookedViaPatch(row, via), activityPoints: 100 };
    expect(r.odCommissionPct).toBeUndefined();
    // 100 points = 1,000; TDS 20; 980 left. Ours: 50 + 40% of 930 = 422; the customer gets 558 off 2,360.
    expect(calcQuote(r)).toMatchObject({ tdsPct: 2, tds: 20, commission: 980, margin: 422, offer: 558, policyAmount: 2360, payable: 1802 });
  });
  it('asks for points or percentages, never both', () => {
    const r = { ...row, partner: via };
    expect([hidesField(r, 'activityPoints'), hidesField(r, 'odCommissionPct'), hidesField(r, 'tpCommissionPct')]).toEqual([false, true, true]);
    const plain = { ...row, partner: 'PB Partners Offline' };
    expect([hidesField(plain, 'activityPoints'), hidesField(plain, 'tpCommissionPct')]).toEqual([true, false]);
  });
  it('drops the points when another way of booking is chosen', () => {
    expect(bookedViaPatch({ ...row, partner: via, activityPoints: 100 }, 'PB Partners Offline')).toEqual({ partner: 'PB Partners Offline', activityPoints: undefined });
  });
});

describe('changing the cover of one row', () => {
  const blank: QuoteRow = { insurer: '', policyType: 'Zero Depreciation' };
  it('takes the blank rows with it', () => {
    expect(changeCover([blank, blank], 0, 'Third Party').map((r) => r.policyType)).toEqual(['Third Party', 'Third Party']);
  });
  it('leaves the others alone once one of them is filled or both kinds are in use', () => {
    expect(changeCover([blank, row, blank], 0, 'Third Party').map((r) => r.policyType)).toEqual(['Third Party', 'Zero Depreciation', 'Zero Depreciation']);
    const tp = { ...blank, policyType: 'Third Party' };
    expect(changeCover([tp, blank, blank], 1, 'Third Party').map((r) => r.policyType)).toEqual(['Third Party', 'Third Party', 'Zero Depreciation']);
  });
});

describe('rows saved earlier', () => {
  it('takes the new name for PB Partners and drops add-ons, leaving every figure alone', () => {
    const old = { ...row, partner: 'PB Partners', odPremium: 1000, tpPremium: 714, odCommissionPct: 10 };
    const now = toCurrentRow(old);
    expect(now.partner).toBe('PB Partners Offline');
    expect(now).not.toHaveProperty('addons');
    expect(calcQuote(now)).toMatchObject((({ policyAmount, tds, commission, payable }) => ({ policyAmount, tds, commission, payable }))(calcQuote(old)));
    expect(toCurrentRow({ ...row, partner: 'PB Partners - Activity Points' }).partner).toBe('PB Partners - Activity Points');
  });
});
