import { CLEARED_UNTIL, completedCutoff, hidesOldCompleted, weekStartIst } from '../src/solutions/daily-activity';

describe('daily activity weekly list', () => {
  it('starts the week at Sunday midnight, India time', () => {
    // Monday 21 Dec 2026 in India: the week began on Sunday the 20th.
    expect(weekStartIst(new Date('2026-12-21T10:00:00+05:30')).toISOString()).toBe('2026-12-19T18:30:00.000Z');
    // Just after midnight on Sunday is already the new week; just before it is still the old one.
    expect(weekStartIst(new Date('2026-12-27T00:10:00+05:30')).toISOString()).toBe('2026-12-26T18:30:00.000Z');
    expect(weekStartIst(new Date('2026-12-26T23:50:00+05:30')).toISOString()).toBe('2026-12-19T18:30:00.000Z');
  });
  it('also leaves out what was already completed at the one-time clear-out, then goes by the week', () => {
    expect(completedCutoff(new Date('2026-12-22T09:00:00+05:30'))).toEqual(CLEARED_UNTIL);
    expect(completedCutoff(new Date('2026-12-28T09:00:00+05:30'))).toEqual(weekStartIst(new Date('2026-12-28T09:00:00+05:30')));
  });
  it('hides old completed items only when nobody is searching or filtering', () => {
    expect(hidesOldCompleted({ ticketType: 'DailyActivity' })).toBe(true);
    for (const q of [{ search: 'quotation' }, { status: 'Closed' }, { activityDate: '2026-12-04' }]) {
      expect(hidesOldCompleted({ ticketType: 'DailyActivity', ...q })).toBe(false);
    }
    expect(hidesOldCompleted({ ticketType: 'Insurance' })).toBe(false);
  });
});
