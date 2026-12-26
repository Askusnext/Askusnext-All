import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import localeData from 'dayjs/plugin/localeData';
import weekday from 'dayjs/plugin/weekday';
import PeriodPicker from '../src/components/PeriodPicker';
import { monthPeriod, periodText, type Period } from '../src/lib/period';

// The calendar adds these to its own copy of dayjs; under test ours is a separate one.
dayjs.extend(weekday);
dayjs.extend(localeData);
afterEach(cleanup);
function Page({ start }: { start?: Period }) {
  const [p, setP] = useState<Period | undefined>(start);
  return <><PeriodPicker value={p} onChange={setP} allLabel="Any time" /><output>{p ?? 'all'}</output></>;
}
const pick = async (label: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Period' }));
  fireEvent.click(await screen.findByText(label, { selector: '.ant-select-item-option-content' }));
  return screen.getByRole('status').textContent;
};

it('chooses the last 1 year, a month, any two dates or everything', async () => {
  const today = dayjs().format('YYYY-MM-DD');
  const firstDay = dayjs().subtract(11, 'month').format('YYYY-MM-01');
  render(<Page start={monthPeriod(dayjs())} />);
  expect(screen.queryByLabelText('From date')).toBeNull();
  expect(await pick('Last 1 year')).toBe(`${firstDay}_${today}`);
  // Custom dates start from what was shown, and are then changed one at a time.
  expect(await pick('Custom dates')).toBe(`${firstDay}_${today}`);
  const from = screen.getByLabelText('From date');
  fireEvent.mouseDown(from);
  fireEvent.change(from, { target: { value: dayjs().subtract(1, 'year').format('DD/MM/YYYY') } });
  fireEvent.keyDown(from, { key: 'Enter', keyCode: 13 });
  expect(screen.getByRole('status').textContent).toBe(`${dayjs().subtract(1, 'year').format('YYYY-MM-DD')}_${today}`);
  expect(await pick('Choose a month')).toBe(today.slice(0, 7));
  expect(await pick('Any time')).toBe('all');
}, 20_000);

it('names the period in headings', () => {
  expect(periodText('2026-12')).toBe('December 2026');
  expect(periodText('2026-01-01_2026-12-27')).toBe('1 Jan 2026 to 27 Dec 2026');
});
