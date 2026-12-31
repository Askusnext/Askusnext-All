import { useEffect, useState } from 'react';
import { Alert, Button, message } from 'antd';
import { LoginOutlined, LogoutOutlined } from '@ant-design/icons';
import { attendanceApi } from '../api/attendance';
import { leaveApi, type TodayStatus } from '../api/leave';
import { ATTENDANCE_CHANGED, getFix } from '../lib/location';
import TrackingConsentNotice from './TrackingConsentNotice';

export const OFF_DAY = ['WeekOff', 'Holiday', 'OnLeave'];
const istTime = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

/** What the person still has to do about today's attendance; null once it is all marked, or on a day off. */
export const attendanceStep = (t: TodayStatus | null): 'in' | 'out' | null =>
  !t ? null : t.canCheckOut ? 'out' : t.canCheckIn && !OFF_DAY.includes(t.status ?? '') ? 'in' : null;
export const shiftIsOver = (t: TodayStatus) => istTime() >= t.shiftEnd;
/** Worth interrupting for: not checked in yet, or the shift is over and they have not checked out. */
export const attendanceDue = (t: TodayStatus | null) => attendanceStep(t) === 'in' || (attendanceStep(t) === 'out' && shiftIsOver(t!));

/** One button only: Check in until that is done, then Check out, then nothing. */
export default function AttendanceReminder({ today, onChanged }: { today: TodayStatus; onChanged: () => void }) {
  const step = attendanceStep(today);
  const [notice, setNotice] = useState<{ version: string; accepted: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (step === 'in') attendanceApi.me().then((me) => setNotice({ version: me.consentVersion, accepted: me.consented })).catch(() => undefined);
  }, [step]);

  if (!step) return null;
  if (step === 'in' && notice && !notice.accepted) return <TrackingConsentNotice version={notice.version} onAccepted={() => setNotice({ ...notice, accepted: true })} />;

  const act = async () => {
    setBusy(true);
    try {
      // Checking in needs the location. Checking out must always work, so it only adds one when it is available.
      if (step === 'in') await leaveApi.checkIn(await getFix());
      else await leaveApi.checkOut(await getFix(8000).catch(() => ({})));
      message.success(step === 'in' ? 'Checked in. Location is shared until you check out.' : 'Checked out. Location sharing has stopped.');
      window.dispatchEvent(new Event(ATTENDANCE_CHANGED));
      onChanged();
    } catch (e) { message.error(e instanceof Error ? e.message : 'Something went wrong'); } finally { setBusy(false); }
  };
  return (
    <Alert type={step === 'in' ? 'warning' : 'info'} showIcon style={{ marginBottom: 16 }}
      message={step === 'in' ? 'You have not checked in today' : attendanceDue(today) ? 'Your shift is over: remember to check out' : 'You are checked in. Check out when you finish work.'}
      action={<Button type="primary" loading={busy} disabled={step === 'in' && !notice} icon={step === 'in' ? <LoginOutlined /> : <LogoutOutlined />} onClick={() => void act()}>{step === 'in' ? 'Check in' : 'Check out'}</Button>} />
  );
}
