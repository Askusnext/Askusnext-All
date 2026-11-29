/** The office day: 8h 30m of work + 30 min lunch + 15 min break = 9h 15m at work (09:00–18:15). */
export const SHIFT_START = '09:00';
export const WORK_MINUTES = 8 * 60 + 30;
export const LUNCH_MINUTES = 30;
export const BREAK_MINUTES = 15;
export const SHIFT_MINUTES = WORK_MINUTES + LUNCH_MINUTES + BREAK_MINUTES;

/** Location is never tracked for longer than this after the first start of the day. */
export const TRACKING_MAX_MINUTES = 12 * 60;

/** Breaks come off only once a day is long enough to have had them. */
export const workedWithoutBreaks = (atWork: number) =>
  atWork - Math.min(LUNCH_MINUTES + BREAK_MINUTES, Math.max(0, atWork - 5 * 60));
