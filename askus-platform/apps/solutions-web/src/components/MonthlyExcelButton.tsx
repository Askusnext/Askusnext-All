import { useState } from 'react';
import dayjs from 'dayjs';
import { Button, DatePicker, Popover, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { downloadWorkItemsExcel } from '../api/workItemsExcel';

/** Choose a month and download its work items, with the insurance money details, as Excel. */
export default function MonthlyExcelButton() {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(dayjs().startOf('month'));
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      await downloadWorkItemsExcel(month.format('YYYY-MM'));
      setOpen(false);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not make the Excel file');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Popover trigger="click" placement="bottomRight" open={open} onOpenChange={setOpen} title="Work items created in"
      content={(
        <div style={{ display: 'flex', gap: 8 }}>
          <DatePicker picker="month" aria-label="Month" format="MMM YYYY" value={month} allowClear={false} inputReadOnly
            disabledDate={(d) => d.isAfter(dayjs(), 'month')} onChange={(d) => d && setMonth(d)} />
          <Button type="primary" loading={busy} onClick={() => void download()}>Download</Button>
        </div>
      )}>
      <Button icon={<DownloadOutlined />}>Monthly Excel</Button>
    </Popover>
  );
}
