import type { PremiumIntimationInput, PremiumIntimationLine } from '../types';

/** Mirrors the backend's calculation so the live preview matches what the saved PDF will show. */
export function computePremiumIntimationTotals(d: Pick<PremiumIntimationInput, 'odRows' | 'tpRows' | 'gstPercent'>) {
  const sum = (rows: PremiumIntimationLine[] | undefined) => (rows ?? []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const odTotal = sum(d.odRows);
  const tpTotal = sum(d.tpRows);
  const netPremium = odTotal + tpTotal;
  const gstAmount = Math.round((netPremium * (Number(d.gstPercent) || 0)) / 100);
  return { odTotal, tpTotal, netPremium, gstAmount, totalPayable: netPremium + gstAmount };
}

export const emptyLine = (): PremiumIntimationLine => ({ label: '', amount: 0 });

export const DEFAULT_PREMIUM_INTIMATION: PremiumIntimationInput = {
  zone: '', capacitySpecs: '', quoteRefNo: 'NA', asOnDate: new Date().toISOString().slice(0, 10),
  planYears: 1, vehicleAgeYears: undefined, intermediary: '',
  odRows: [{ label: 'Effective OD', amount: 0 }],
  tpRows: [{ label: 'Basic Third Party (TP)', amount: 0 }],
  gstPercent: 18,
};
