/** Completed daily activities leave the day-to-day list every Sunday; they stay searchable. */

/** Midnight (India time) at the start of the current week, which begins on Sunday. */
export function weekStartIst(now = new Date()): Date {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now); // YYYY-MM-DD in India
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay()); // Sunday = 0
  return new Date(`${d.toISOString().slice(0, 10)}T00:00:00+05:30`);
}

/** A one-time clear-out: everything already completed by this moment was taken off the list (asked for on 21 Dec 2026). */
export const CLEARED_UNTIL = new Date('2026-12-21T19:00:00+05:30');

/** Completed items closed before this are left out of the plain list: the start of this week, or the clear-out if later. */
export function completedCutoff(now = new Date()): Date {
  const week = weekStartIst(now);
  return week > CLEARED_UNTIL ? week : CLEARED_UNTIL;
}

/** Whether last week's completed items should be left out: only on a plain look at the list, never while looking for something. */
export const hidesOldCompleted = (q: { ticketType?: string; search?: string; status?: string; activityDate?: string; drafts?: string }) =>
  q.ticketType === 'DailyActivity' && !q.search && !q.status && !q.activityDate && q.drafts !== 'true';
