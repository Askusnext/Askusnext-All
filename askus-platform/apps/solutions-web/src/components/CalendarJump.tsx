import { Button, DatePicker, Dropdown, message } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { addMonths, daysIn } from '../lib/calendarDates';

const JUMPS = [
  { key: '1', label: 'Next month' }, { key: '3', label: '3 months ahead' }, { key: '12', label: 'Next year' },
  { key: '-1', label: 'Previous month' }, { key: '-12', label: 'Previous year' },
];

/** Moves a calendar to any date, or a month or a year on or back from the day it shows. Days are YYYY-MM-DD. */
export default function CalendarJump({ value, onDate, onMonths, size }: { value: string; onDate: (d: string) => void; onMonths: (d: string) => void; size?: 'small' }) {
  return (
    <>
      <DatePicker aria-label="Go to date" size={size} format="DD/MM/YYYY" allowClear={false} style={{ width: 135 }} value={dayjs(value)} onChange={(d) => d && onDate(d.format('YYYY-MM-DD'))} />
      <Dropdown trigger={['click']} menu={{ items: JUMPS, onClick: ({ key }) => onMonths(addMonths(value, Number(key))) }}>
        <Button size={size}>Go to <DownOutlined /></Button>
      </Dropdown>
    </>
  );
}

/** Any two dates, both included, up to `maxDays` apart. */
export function CustomDates({ from, to, maxDays, onChange }: { from: string; to: string; maxDays: number; onChange: (from: string, to: string) => void }) {
  return (
    <DatePicker.RangePicker aria-label="Custom dates" format="DD/MM/YYYY" allowClear={false} style={{ maxWidth: 270 }} value={[dayjs(from), dayjs(to)]}
      onChange={(r) => {
        if (!r?.[0] || !r[1]) return;
        const [a, b] = [r[0].format('YYYY-MM-DD'), r[1].format('YYYY-MM-DD')];
        if (daysIn(a, b) > maxDays) message.warning(`Choose at most ${maxDays} days`);
        else onChange(a, b);
      }} />
  );
}
