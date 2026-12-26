import dayjs, { type Dayjs } from 'dayjs';

/** The days a report covers, as the server takes them: YYYY-MM, or YYYY-MM-DD_YYYY-MM-DD with both days included. */
export type Period = string;

export const monthPeriod = (d: Dayjs): Period => d.format('YYYY-MM');
export const datesPeriod = (from: Dayjs, to: Dayjs): Period => `${from.format('YYYY-MM-DD')}_${to.format('YYYY-MM-DD')}`;
/** The last `n` months, this one included, up to today. */
const lastMonths = (n: number) => datesPeriod(dayjs().subtract(n - 1, 'month').startOf('month'), dayjs());

export const PRESETS: { key: string; label: string; period: () => Period }[] = [
  { key: 'this', label: 'This month', period: () => monthPeriod(dayjs()) },
  { key: 'last', label: 'Last month', period: () => monthPeriod(dayjs().subtract(1, 'month')) },
  { key: '3', label: 'Last 3 months', period: () => lastMonths(3) },
  { key: '6', label: 'Last 6 months', period: () => lastMonths(6) },
  { key: '12', label: 'Last 1 year', period: () => lastMonths(12) },
];

export const isMonth = (p: Period) => !p.includes('_');
export function periodDays(p: Period): [Dayjs, Dayjs] {
  if (isMonth(p)) return [dayjs(`${p}-01`), dayjs(`${p}-01`).endOf('month')];
  const [from, to] = p.split('_');
  return [dayjs(from), dayjs(to)];
}
/** For headings: "December 2026", or "1 Jan 2026 to 27 Dec 2026". */
export function periodText(p: Period) {
  const [from, to] = periodDays(p);
  return isMonth(p) ? from.format('MMMM YYYY') : from.isSame(to, 'day') ? from.format('D MMM YYYY') : `${from.format('D MMM YYYY')} to ${to.format('D MMM YYYY')}`;
}
