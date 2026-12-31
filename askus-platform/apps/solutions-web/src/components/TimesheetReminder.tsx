import { Alert, Button } from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../api/api';

interface Sheet { userId: string; entries: { date: string; status: string; hours: number }[] }

/** Whether this person's timesheet still has nothing for `day`. Never on a Sunday, which the timesheet keeps locked. */
export async function timesheetMissing(userId: string, day: string): Promise<boolean> {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = date.getUTCDay();
  if (weekday === 0) return false;
  const monday = new Date(date.getTime() - (weekday - 1) * 86_400_000).toISOString().slice(0, 10);
  // An Admin gets the whole team's sheets: only their own counts here.
  const mine = ((await api.getTimesheet(monday)) as Sheet[]).find((s) => s.userId === userId);
  const entry = mine?.entries.find((e) => e.date === day);
  return !entry || (['Present', 'Half Day'].includes(entry.status) && !(entry.hours > 0));
}

export default function TimesheetReminder({ onOpen }: { onOpen: () => void }) {
  const navigate = useNavigate();
  return (
    <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="You have not filled in today's timesheet"
      action={<Button type="primary" icon={<EditOutlined />} onClick={() => { onOpen(); navigate('/timesheet'); }}>Fill timesheet</Button>} />
  );
}
