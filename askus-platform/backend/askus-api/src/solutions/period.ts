import { BadRequestException } from '@nestjs/common';
import { monthOf } from './partner-plan';

const DAY_MS = 86_400_000;
/** The calendar day (YYYY-MM-DD) a moment falls on in India. */
export const istDate = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const realDay = (d: string) => /^20\d{2}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);

/** The month `n` before YYYY-MM. */
export const monthBack = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
};

export interface Period {
  /** As it was asked for: YYYY-MM, or YYYY-MM-DD_YYYY-MM-DD. */
  key: string;
  /** First and last day, India time. */
  from: string; to: string;
  /** The same as moments; `end` is the first one after the period. */
  start: Date; end: Date;
  /** Every month (YYYY-MM) it touches, oldest first. */
  months: string[];
  isMonth: boolean;
}

/** The days a report covers: one month, or from one day to another (both included). This month when nothing is asked. */
export function periodOf(asked?: string): Period {
  const key = asked || istDate(new Date()).slice(0, 7);
  const isMonth = /^20\d{2}-(0[1-9]|1[0-2])$/.test(key);
  let from: string, to: string;
  if (isMonth) {
    from = `${key}-01`;
    to = istDate(new Date(monthOf(from).end.getTime() - 1));
  } else {
    [from, to] = key.split('_');
    if (key.split('_').length !== 2 || !realDay(from) || !realDay(to)) throw new BadRequestException('Choose a month, or a first and a last date.');
    if (from > to) throw new BadRequestException('The first date must be before the last date.');
  }
  const start = new Date(`${from}T00:00:00+05:30`);
  const end = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + DAY_MS);
  if (end.getTime() - start.getTime() > 731 * DAY_MS) throw new BadRequestException('Choose 2 years or less.');
  const months: string[] = [];
  for (let m = to.slice(0, 7); m >= from.slice(0, 7); m = monthBack(m, 1)) months.unshift(m);
  return { key, from, to, start, end, months, isMonth };
}

/** The last `n` months, this one included, up to today. */
export function lastMonths(n: number): Period {
  const today = istDate(new Date());
  return periodOf(`${monthBack(today.slice(0, 7), Math.min(24, Math.max(1, n)) - 1)}-01_${today}`);
}

const words = (day: string) => day.split('-').reverse().join('/');
/** For a heading: 12/2026, or 01/01/2026 to 27/12/2026. */
export const periodWords = (p: Period) => (p.isMonth ? `${p.key.slice(5)}/${p.key.slice(0, 4)}` : `${words(p.from)} to ${words(p.to)}`);
