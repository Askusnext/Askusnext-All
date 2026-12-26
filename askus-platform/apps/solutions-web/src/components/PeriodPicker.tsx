import { useState } from 'react';
import { DatePicker, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { PRESETS, datesPeriod, isMonth, monthPeriod, periodDays, type Period } from '../lib/period';

/** `allLabel` adds a first choice that covers everything; the value is then undefined. */
type Props =
  | { value: Period; onChange: (p: Period) => void; allLabel?: undefined }
  | { value: Period | undefined; onChange: (p: Period | undefined) => void; allLabel: string };

/** Which days a report covers: a ready choice such as the last 1 year, any month, or any two dates. */
export default function PeriodPicker({ value, onChange, allLabel }: Props) {
  const [mode, setMode] = useState(() => (!value ? 'all' : PRESETS.find((p) => p.period() === value)?.key ?? (isMonth(value) ? 'month' : 'dates')));
  const set = onChange as (p: Period | undefined) => void;
  const [from, to] = periodDays(value ?? monthPeriod(dayjs()));
  const today = dayjs();
  const future = (d: Dayjs) => d.isAfter(today, 'day');
  const last = to.isAfter(today) ? today : to;
  const choose = (key: string) => {
    setMode(key);
    if (key === 'all') set(undefined);
    else if (key === 'month') set(monthPeriod(last));
    else if (key === 'dates') set(datesPeriod(from, last));
    else set(PRESETS.find((p) => p.key === key)!.period());
  };
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <Select aria-label="Period" value={mode} onChange={choose} style={{ width: 160 }} listHeight={320}
        options={[...(allLabel ? [{ value: 'all', label: allLabel }] : []), ...PRESETS.map((p) => ({ value: p.key, label: p.label })), { value: 'month', label: 'Choose a month' }, { value: 'dates', label: 'Custom dates' }]} />
      {mode === 'month' && value && (
        <DatePicker picker="month" aria-label="Month" format="MMM YYYY" allowClear={false} inputReadOnly value={from} disabledDate={(d) => d.isAfter(today, 'month')} onChange={(d) => d && set(monthPeriod(d))} />
      )}
      {mode === 'dates' && value && (
        <>
          <DatePicker aria-label="From date" format="DD/MM/YYYY" allowClear={false} style={{ width: 130 }} value={from} disabledDate={future} onChange={(d) => d && set(datesPeriod(d, d.isAfter(last, 'day') ? d : last))} />
          to
          <DatePicker aria-label="To date" format="DD/MM/YYYY" allowClear={false} style={{ width: 130 }} value={last} disabledDate={future} onChange={(d) => d && set(datesPeriod(d.isBefore(from, 'day') ? d : from, d))} />
        </>
      )}
    </span>
  );
}
