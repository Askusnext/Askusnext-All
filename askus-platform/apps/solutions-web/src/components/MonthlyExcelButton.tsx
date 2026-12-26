import { useState } from 'react';
import dayjs from 'dayjs';
import { Button, Popover, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import PeriodPicker from './PeriodPicker';
import { monthPeriod, periodText } from '../lib/period';
import { downloadMonthlyExcel, type MonthlyReport } from '../api/workItemsExcel';

/** Choose a month or any dates and download it as Excel: its work items with the insurance money details, or what each person did. */
export default function MonthlyExcelButton({ report = 'work-items', title = 'Work items created in', label = 'Excel report' }: { report?: MonthlyReport; title?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState(() => monthPeriod(dayjs()));
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      await downloadMonthlyExcel(report, period);
      setOpen(false);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not make the Excel file');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Popover trigger="click" placement="bottomRight" open={open} onOpenChange={setOpen} title={title}
      content={(
        <div style={{ display: 'grid', gap: 10, justifyItems: 'start', maxWidth: 320 }}>
          <PeriodPicker value={period} onChange={setPeriod} />
          <span style={{ color: '#475569' }}>{periodText(period)}</span>
          <Button type="primary" loading={busy} onClick={() => void download()}>Download</Button>
        </div>
      )}>
      <Button icon={<DownloadOutlined />}>{label}</Button>
    </Popover>
  );
}
