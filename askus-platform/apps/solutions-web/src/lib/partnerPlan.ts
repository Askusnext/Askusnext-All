/** The Askus Partner plan as the user form shows it. The server holds the real figures (partner-plan.ts); keep the two in step. */
export type PartnerCategory = 'FREELANCER' | 'EXPERIENCED';

export const PARTNER_TIERS = [
  { key: '0-2', label: 'Experienced · 0–2 years', minYears: 0, maxYears: 2, basicPay: 12_500, motorTarget: 350_000 },
  { key: '3-5', label: 'Experienced · 3–5 years', minYears: 3, maxYears: 5, basicPay: 18_500, motorTarget: 500_000 },
  { key: '5+', label: 'Experienced · above 5 years', minYears: 6, maxYears: 99, basicPay: 25_000, motorTarget: 700_000 },
];

export const tierFor = (years?: number | null) => {
  const y = Math.max(0, Math.floor(years ?? 0));
  return PARTNER_TIERS.find((t) => y >= t.minYears && y <= t.maxYears) ?? PARTNER_TIERS[0];
};

export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** A short label for a partner in a list: "Freelancer" or "Experienced · 3 yrs". */
export const partnerLabel = (category?: string | null, years?: number | null) =>
  category === 'EXPERIENCED' ? `Experienced · ${years ?? 0} yr${years === 1 ? '' : 's'}` : category === 'FREELANCER' ? 'Freelancer' : '';
