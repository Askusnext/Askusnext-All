import { STAFF_KEYS, authFetch } from './session';

/** Dashboard counters, analytics and renewals. Each figure is computed on the server from the tickets the caller may see. */

export interface CategoryCounter {
  category: string;
  ticketType: string;
  total: number;
  queue: number;
  open: number;
  expiring: number;
  expired: number;
}

export interface Counters {
  asOf: string;
  categories: CategoryCounter[];
  totals: { total: number; queue: number; open: number; expiring: number; expired: number };
}

export interface TicketVolume {
  months: { month: string; label: string; total: number; byCategory: Record<string, number> }[];
  categoryBreakdown: { category: string; count: number }[];
  resolution: { resolvedCount: number; avgHours: number | null; byCategory: { category: string; resolvedCount: number; avgHours: number }[] };
}

export interface RenewalRow {
  ticketId: string;
  ticketNumber: string;
  customerName: string;
  customerMobile: string;
  vehicleRegNo: string | null;
  insurer: string;
  expiryDate: string;
  daysLeft: number;
  state: 'expiring' | 'expired';
  renewalTicket: { id: string; ticketNumber: string; status: string } | null;
}

export interface Renewals {
  asOf: string;
  windowDays: number;
  expiring: RenewalRow[];
  expired: RenewalRow[];
}

const call = <T,>(path: string, method = 'GET') => authFetch<T>(STAFF_KEYS, path, { method });

export const ticketingApi = {
  counters: (userId?: string) => call<Counters>(`/dashboard/counters${userId ? `?userId=${userId}` : ''}`),
  /** `period` is YYYY-MM or two dates (see lib/period). */
  volume: (period: string) => call<TicketVolume>(`/analytics/ticket-volume?month=${period}`),
  renewals: (days = 30) => call<Renewals>(`/renewals/upcoming?days=${days}`),
  generateRenewals: () => call<{ created: number; tickets: string[] }>('/renewals/generate', 'POST'),
};

export const CATEGORY_LABEL: Record<string, string> = {
  insurance: 'Insurance', new_insurance: 'New Insurance (old form)', taxi: 'O2 Taxi', general: 'General', daily_activity: 'Daily activity', support: 'Support',
  payment: 'Payment', office: 'Office', other: 'Other', loans: 'Loans',
  cc_bill_payment: 'CC Bill Payment', cc_swipe: 'CC Swipe',
};
