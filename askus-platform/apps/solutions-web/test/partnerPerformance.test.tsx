// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const perf = (over: object) => ({
  partner: { id: 'p1', name: 'Hari', code: 'AP000001', experienceYears: 1 }, month: '2026-12', daysLeft: 11, daysInMonth: 31, closedItems: 3,
  category: 'EXPERIENCED', tier: { key: '0-2', label: 'Experienced · 0–2 years' }, basicPay: 12500, totalTarget: 7_000_000, totalAchieved: 560_000,
  commission: 0, incentive: 8000, earned: 20500,
  segments: [
    { key: 'motor', label: 'Motor Insurance', target: 350000, achieved: 560000, remaining: 0, percent: 100, incentive: 8000, incentiveRule: '₹4,000 for every ₹1 lakh above the target', tracked: true },
    { key: 'health', label: 'Health Insurance', target: 250000, achieved: 0, remaining: 250000, percent: 0, incentive: 0, incentiveRule: null, tracked: false },
  ],
  ...over,
});
let next: object = perf({});
vi.mock('../src/api/api', () => ({ apiClient: { getPartnerPerformance: () => Promise.resolve(next) } }));
import PartnerPerformance from '../src/components/PartnerPerformance';

describe('partner dashboard', () => {
  it('shows an experienced partner their targets, basic pay and earnings', async () => {
    next = perf({});
    render(<PartnerPerformance />);
    await waitFor(() => expect(screen.getByText('Your monthly targets')).toBeTruthy());
    expect(screen.getByText('Experienced · 0–2 years')).toBeTruthy();
    expect(screen.getByText('₹12,500')).toBeTruthy();
    expect(screen.getByText('₹20,500')).toBeTruthy();
    expect(screen.getByText('Motor Insurance')).toBeTruthy();
    expect(screen.getByText('Target met')).toBeTruthy();
    expect(screen.getByText('Tracking soon')).toBeTruthy();
    expect(screen.getByText('All tracked targets achieved')).toBeTruthy();
  });
  it('shows a freelancer their business and commission, with no target', async () => {
    next = perf({ category: 'FREELANCER', tier: null, basicPay: 0, totalTarget: null, commission: 1300, incentive: 0, earned: 1300,
      segments: [{ key: 'motor', label: 'Motor Insurance', target: null, achieved: 100000, remaining: null, percent: null, incentive: 0, incentiveRule: null, tracked: true }] });
    render(<PartnerPerformance />);
    await waitFor(() => expect(screen.getByText('Your business this month')).toBeTruthy());
    expect(screen.getByText('Askus Partner - Freelancer')).toBeTruthy();
    expect(screen.getByText('₹1,300')).toBeTruthy();
    expect(screen.getByText('No target')).toBeTruthy();
  });
});
