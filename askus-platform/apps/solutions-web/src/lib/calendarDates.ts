/** Calendar days written YYYY-MM-DD. */
const DAY_MS = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export const addDays = (d: string, n: number) => iso(utc(d) + n * DAY_MS);
/** How many days from `from` to `to`, counting both. */
export const daysIn = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS) + 1;

/** The same day of the month, `n` months away; the last day when that month is shorter. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + n, Math.min(day, last)));
}

/** The server answers for at most this many days at a time. */
export const MAX_DAYS_PER_CALL = 62;

/** A long stretch of days cut into parts the server accepts. */
export function dateParts(from: string, to: string): [string, string][] {
  const out: [string, string][] = [];
  for (let start = from; start <= to; start = addDays(start, MAX_DAYS_PER_CALL)) {
    const end = addDays(start, MAX_DAYS_PER_CALL - 1);
    out.push([start, end < to ? end : to]);
  }
  return out;
}
