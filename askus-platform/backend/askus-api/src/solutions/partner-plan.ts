/**
 * What an Askus Partner is paid and expected to bring in. A freelancer has no target and earns commission. An experienced
 * partner has a monthly basic pay and monthly business targets: the Motor target and the basic pay step up with years of
 * experience, the other products' targets and every incentive rate are the same for everyone.
 */
export type PartnerCategory = 'FREELANCER' | 'EXPERIENCED';

export interface PartnerProfile { category: PartnerCategory; experienceYears: number | null }

export interface Tier { key: string; label: string; minYears: number; maxYears: number; basicPay: number; motorTarget: number }

export const TIERS: Tier[] = [
  { key: '0-2', label: 'Experienced · 0–2 years', minYears: 0, maxYears: 2, basicPay: 12_500, motorTarget: 350_000 },
  { key: '3-5', label: 'Experienced · 3–5 years', minYears: 3, maxYears: 5, basicPay: 18_500, motorTarget: 500_000 },
  { key: '5+', label: 'Experienced · above 5 years', minYears: 6, maxYears: 99, basicPay: 25_000, motorTarget: 700_000 },
];

export type SegmentKey = 'motor' | 'health' | 'term' | 'personalLoan' | 'vehicleLoan' | 'homeLoan' | 'instantLoan';

export interface Segment {
  key: SegmentKey; label: string;
  /** Monthly basic target in rupees (Motor is replaced by the partner's tier). */
  target: number;
  /** Incentive: `amount` for every full `per` rupees of business above the target. Null where the plan does not say. */
  per: number | null; amount: number | null;
  /** Whether a work item type feeds this product yet. */
  tracked: boolean;
}

export const SEGMENTS: Segment[] = [
  { key: 'motor', label: 'Motor Insurance', target: 350_000, per: 100_000, amount: 4_000, tracked: true },
  { key: 'health', label: 'Health Insurance', target: 250_000, per: 100_000, amount: 5_000, tracked: false },
  { key: 'term', label: 'Term Insurance', target: 200_000, per: 100_000, amount: 5_000, tracked: false },
  { key: 'personalLoan', label: 'Personal Loan', target: 650_000, per: 100_000, amount: 2_000, tracked: true },
  { key: 'vehicleLoan', label: 'Vehicle Loan', target: 500_000, per: 100_000, amount: 2_000, tracked: true },
  { key: 'homeLoan', label: 'Home Loan', target: 3_000_000, per: 500_000, amount: 2_000, tracked: true },
  { key: 'instantLoan', label: 'Instant Loan', target: 500_000, per: null, amount: null, tracked: false },
];

export const tierFor = (years: number | null | undefined): Tier => {
  const y = Math.max(0, Math.floor(years ?? 0));
  return TIERS.find((t) => y >= t.minYears && y <= t.maxYears) ?? TIERS[0];
};

/** One closed piece of business that counts toward a partner. */
export interface BusinessItem { segment: SegmentKey | null; amount: number; commission?: number }

export interface SegmentResult {
  key: SegmentKey; label: string; target: number | null; achieved: number; remaining: number | null; percent: number | null;
  incentive: number; incentiveRule: string | null; tracked: boolean;
}

export interface Performance {
  category: PartnerCategory; tier: { key: string; label: string } | null;
  basicPay: number; totalTarget: number | null; totalAchieved: number; commission: number;
  incentive: number; earned: number; segments: SegmentResult[];
}

const lakh = (n: number) => `₹${n >= 100_000 ? `${(n / 100_000).toString().replace(/\.0+$/, '')} lakh` : n.toLocaleString('en-IN')}`;

export function computePerformance(profile: PartnerProfile, items: BusinessItem[]): Performance {
  const experienced = profile.category === 'EXPERIENCED';
  const tier = experienced ? tierFor(profile.experienceYears) : null;
  const segments: SegmentResult[] = SEGMENTS.map((s) => {
    const achieved = items.filter((i) => i.segment === s.key).reduce((sum, i) => sum + i.amount, 0);
    const target = !experienced ? null : s.key === 'motor' ? tier!.motorTarget : s.target;
    const over = target == null ? 0 : Math.max(0, achieved - target);
    const incentive = experienced && s.per && s.amount ? Math.floor(over / s.per) * s.amount : 0;
    return {
      key: s.key, label: s.label, target, achieved,
      remaining: target == null ? null : Math.max(0, target - achieved),
      percent: target ? Math.min(100, Math.round((achieved / target) * 100)) : null,
      incentive,
      incentiveRule: s.per && s.amount ? `₹${s.amount.toLocaleString('en-IN')} for every ${lakh(s.per)} above the target` : null,
      tracked: s.tracked,
    };
  });
  const incentive = segments.reduce((sum, s) => sum + s.incentive, 0);
  const commission = !experienced ? items.reduce((sum, i) => sum + (i.commission ?? 0), 0) : 0;
  const basicPay = tier?.basicPay ?? 0;
  return {
    category: profile.category,
    tier: tier ? { key: tier.key, label: tier.label } : null,
    basicPay,
    totalTarget: experienced ? segments.reduce((sum, s) => sum + (s.target ?? 0), 0) : null,
    totalAchieved: segments.reduce((sum, s) => sum + s.achieved, 0),
    commission, incentive,
    earned: basicPay + incentive + commission,
    segments,
  };
}

/** The loan type recorded on a work item, as a product. Types the plan does not have map to nothing. */
export const loanSegment = (loanType: string): SegmentKey | null =>
  loanType === 'Personal' ? 'personalLoan' : loanType === 'Vehicle' ? 'vehicleLoan' : loanType === 'Home' ? 'homeLoan' : null;

/** The first and last moment of the month containing `day` (YYYY-MM-DD, India time), and the days left in it. */
export function monthOf(day: string) {
  const [y, m] = day.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const start = new Date(`${y}-${String(m).padStart(2, '0')}-01T00:00:00+05:30`);
  const end = new Date(`${next}-01T00:00:00+05:30`);
  const daysInMonth = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return { start, end, label: `${y}-${String(m).padStart(2, '0')}`, daysLeft: daysInMonth - Number(day.slice(8, 10)) + 1, daysInMonth };
}
