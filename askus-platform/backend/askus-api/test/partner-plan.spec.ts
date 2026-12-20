import { computePerformance, loanSegment, monthOf, tierFor } from '../src/solutions/partner-plan';

describe('partner plan', () => {
  it('steps the basic pay and the Motor target up with experience', () => {
    expect(tierFor(0)).toMatchObject({ basicPay: 12_500, motorTarget: 350_000 });
    expect(tierFor(2)).toMatchObject({ basicPay: 12_500, motorTarget: 350_000 });
    expect(tierFor(3)).toMatchObject({ basicPay: 18_500, motorTarget: 500_000 });
    expect(tierFor(5)).toMatchObject({ basicPay: 18_500, motorTarget: 500_000 });
    expect(tierFor(6)).toMatchObject({ basicPay: 25_000, motorTarget: 700_000 });
    expect(tierFor(null).key).toBe('0-2');
  });

  it('a freelancer has no target and no basic pay, only commission', () => {
    const p = computePerformance({ category: 'FREELANCER', experienceYears: null }, [
      { segment: 'motor', amount: 100_000, commission: 800 }, { segment: 'personalLoan', amount: 400_000, commission: 500 },
    ]);
    expect(p.tier).toBeNull();
    expect(p.totalTarget).toBeNull();
    expect(p.basicPay).toBe(0);
    expect(p.commission).toBe(1_300);
    expect(p.earned).toBe(1_300);
    expect(p.segments.every((s) => s.target === null && s.percent === null)).toBe(true);
    expect(p.totalAchieved).toBe(500_000);
  });

  it('an experienced partner earns basic pay, and incentive only above the target', () => {
    const under = computePerformance({ category: 'EXPERIENCED', experienceYears: 1 }, [{ segment: 'motor', amount: 300_000 }]);
    const motor = under.segments[0];
    expect(motor).toMatchObject({ target: 350_000, achieved: 300_000, remaining: 50_000, percent: 86, incentive: 0 });
    expect(under.earned).toBe(12_500);

    const over = computePerformance({ category: 'EXPERIENCED', experienceYears: 1 }, [
      { segment: 'motor', amount: 560_000 },        // 2.1 lakh over: 2 full lakhs x 4,000
      { segment: 'homeLoan', amount: 4_100_000 },   // 11 lakh over: 2 full 5-lakh blocks x 2,000
      { segment: 'vehicleLoan', amount: 480_000 },  // under target
    ]);
    expect(over.segments.find((s) => s.key === 'motor')!.incentive).toBe(8_000);
    expect(over.segments.find((s) => s.key === 'homeLoan')!.incentive).toBe(4_000);
    expect(over.segments.find((s) => s.key === 'vehicleLoan')!.incentive).toBe(0);
    expect(over.incentive).toBe(12_000);
    expect(over.earned).toBe(12_500 + 12_000);
  });

  it('uses the partner\'s own Motor target and leaves the other targets alone', () => {
    const p = computePerformance({ category: 'EXPERIENCED', experienceYears: 7 }, []);
    expect(p.basicPay).toBe(25_000);
    expect(p.segments.find((s) => s.key === 'motor')!.target).toBe(700_000);
    expect(p.segments.find((s) => s.key === 'health')!.target).toBe(250_000);
    expect(p.totalTarget).toBe(700_000 + 250_000 + 200_000 + 650_000 + 500_000 + 3_000_000 + 500_000);
  });

  it('has no incentive for Instant Loan, which the plan does not price', () => {
    const p = computePerformance({ category: 'EXPERIENCED', experienceYears: 0 }, [{ segment: 'instantLoan', amount: 2_000_000 }]);
    expect(p.segments.find((s) => s.key === 'instantLoan')!.incentive).toBe(0);
  });

  it('maps loan types to products and finds the month', () => {
    expect(loanSegment('Personal')).toBe('personalLoan');
    expect(loanSegment('Home')).toBe('homeLoan');
    expect(loanSegment('Business')).toBeNull();
    const m = monthOf('2026-12-21');
    expect(m.label).toBe('2026-12');
    expect(m.daysInMonth).toBe(31);
    expect(m.daysLeft).toBe(11);
    expect(monthOf('2027-02-28').daysInMonth).toBe(28);
  });
});
