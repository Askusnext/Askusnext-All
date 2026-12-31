import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Modal } from 'antd';
import { useNavigate } from 'react-router-dom';
import { leaveApi, type TodayStatus } from '../api/leave';
import { pendingWorkApi, type PendingWork } from '../api/pendingWork';
import { ATTENDANCE_CHANGED } from '../lib/location';
import AttendanceReminder, { OFF_DAY, attendanceDue, attendanceStep, shiftIsOver } from './AttendanceReminder';
import TimesheetReminder, { timesheetMissing } from './TimesheetReminder';
import PendingWorkList, { leftToDo } from './PendingWorkList';

const HIDE_KEY = 'askus_daily_work_hidden';
const CHECK_EVERY_MS = 5 * 60_000;
const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const hasWork = (w: PendingWork | null) => !!w && leftToDo(w) > 0;

/**
 * The person's attendance and pending work, in a large popup each time the portal is opened. "Don't show this again today" keeps
 * the work away for the rest of that day on this browser; the next day it is back. Attendance is asked for until it is marked:
 * check-in on opening, check-out once more when the shift is over. So is today's timesheet, which a check-out fills in by itself. A portal left open overnight drops the day before,
 * marked or not, and asks about the new day only.
 */
export default function DailyWorkPopup({ userId, name, work: wantsWork, attendance }: { userId: string; name?: string; work: boolean; attendance: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [work, setWork] = useState<PendingWork | null>(null);
  const [today, setToday] = useState<TodayStatus | null>(null);
  const [sheetDue, setSheetDue] = useState(false);
  const [hide, setHide] = useState(false);
  const shown = useRef({ day: '', shiftOver: '', unread: false });

  /** Today's attendance (null when it could not be read), and whether today's timesheet is still empty on a working day. */
  const readToday = useCallback(async () => {
    const [t, missing] = attendance ? await Promise.all([leaveApi.today().catch(() => null), timesheetMissing(userId, todayIst()).catch(() => false)]) : [null, false];
    return { t, sheet: !!t && missing && !OFF_DAY.includes(t.status ?? '') };
  }, [attendance, userId]);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_API_BASE_URL) return undefined;
    let gone = false;
    let running = false;
    const check = async () => {
      const day = todayIst();
      const first = shown.current.day !== day;
      if (running || (!first && (!attendance || shown.current.shiftOver === day))) return;
      running = true;
      if (first && shown.current.day) { setOpen(false); setWork(null); setToday(null); setSheetDue(false); } // yesterday's, still on screen
      try {
        const hidden = localStorage.getItem(HIDE_KEY) === `${userId}:${day}`;
        const [w, { t, sheet }] = await Promise.all([first && wantsWork && !hidden ? pendingWorkApi.mine() : null, readToday()]);
        if (gone) return;
        const due = attendanceDue(t) || sheet;
        const ask = first || shown.current.unread; // attendance could not be read last time: this is still the first asking
        const shiftOver = due && shiftIsOver(t!);
        shown.current = { day, shiftOver: shiftOver ? day : shown.current.shiftOver, unread: attendance && !t };
        if (ask ? due || hasWork(w) : shiftOver) {
          setToday(t); setSheetDue(sheet); setOpen(true);
          if (first) { setHide(false); setWork(hasWork(w) ? w : null); }
        }
      } catch { /* it must never get in the way; the next check tries again */ } finally { running = false; }
    };
    void check();
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    // Back at a computer that slept overnight: the new day at once, not at the next check.
    const back = () => { if (document.visibilityState === 'visible' && shown.current.day && shown.current.day !== todayIst()) void check(); };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    // Marked on the Attendance page meanwhile: the button here follows.
    const follow = () => void readToday().then(({ t, sheet }) => { if (!gone) { setToday(t); setSheetDue(sheet); } });
    window.addEventListener(ATTENDANCE_CHANGED, follow);
    return () => { gone = true; shown.current = { day: '', shiftOver: '', unread: false }; clearInterval(timer); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back); window.removeEventListener(ATTENDANCE_CHANGED, follow); };
  }, [userId, wantsWork, attendance, readToday]);

  // Everything it asked for is done.
  useEffect(() => { if (open && !work && !attendanceStep(today) && !sheetDue) setOpen(false); }, [open, work, today, sheetDue]);

  const close = () => {
    if (hide) localStorage.setItem(HIDE_KEY, `${userId}:${todayIst()}`);
    setOpen(false);
    setWork(null);
  };

  return (
    <Modal open={open} onCancel={close} width={work ? 1000 : 640} centered maskClosable={false} title={work ? `Your work for today${name ? `, ${name}` : ''}` : 'For today'}
      styles={{ body: { maxHeight: '68vh', overflowY: 'auto' } }}
      footer={(
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {work ? <Checkbox checked={hide} onChange={(e) => setHide(e.target.checked)}>Don&apos;t show this again today</Checkbox> : <span />}
          <span style={{ display: 'flex', gap: 8 }}>
            <Button onClick={close}>Close</Button>
            {work && <Button type="primary" onClick={() => { close(); navigate('/tickets?type=PendingWork'); }}>Go to Pending Work</Button>}
          </span>
        </div>
      )}>
      {today && <AttendanceReminder today={today} onChanged={() => { if (!work && !sheetDue) setOpen(false); }} />}
      {sheetDue && <TimesheetReminder onOpen={close} />}
      {work && <PendingWorkList work={work} onOpen={close} />}
    </Modal>
  );
}
