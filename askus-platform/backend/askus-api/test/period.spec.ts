import { lastMonths, periodOf, periodWords } from '../src/solutions/period';

it('covers one month, or two dates with both days included, in India time', () => {
  expect(periodOf('2026-02')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', months: ['2026-02'], isMonth: true });
  const p = periodOf('2025-12-31_2026-02-01');
  expect(p).toMatchObject({ months: ['2025-12', '2026-01', '2026-02'], isMonth: false });
  expect([p.start.toISOString(), p.end.toISOString()]).toEqual(['2025-12-30T18:30:00.000Z', '2026-02-01T18:30:00.000Z']);
  expect(periodOf('2026-05-05_2026-05-05').months).toEqual(['2026-05']);
  expect([periodWords(periodOf('2026-02')), periodWords(p)]).toEqual(['02/2026', '31/12/2025 to 01/02/2026']);
  expect(lastMonths(12).months).toHaveLength(12);
});

it('refuses anything else', () => {
  for (const bad of ['2026-13', '2026-1', '2026-02-30_2026-03-01', '2026-01-01', '2026-01-01_2026-01-02_2026-01-03', '../x']) expect(() => periodOf(bad)).toThrow('Choose a month');
  expect(() => periodOf('2026-03-02_2026-03-01')).toThrow('before the last date');
  expect(() => periodOf('2024-01-01_2026-12-01')).toThrow('2 years');
});
