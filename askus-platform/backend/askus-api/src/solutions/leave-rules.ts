/**
 * How much of a year's leave has been earned by the end of `month` (1-12). Monthly leave is earned in twelve
 * equal parts (18 a year = 1.5 a month) and builds up if unused. Someone who joined during the year earns from
 * their joining month. Nothing is carried into the next year.
 */
export function earnedBy(yearly: number, accruesMonthly: boolean, year: number, month: number, joinedDay: string): number {
  if (!accruesMonthly) return yearly;
  const joinYear = Number(joinedDay.slice(0, 4));
  const first = joinYear < year ? 1 : joinYear > year ? 13 : Number(joinedDay.slice(5, 7));
  const months = Math.max(0, Math.min(12, month) - first + 1);
  return (yearly * months) / 12;
}
