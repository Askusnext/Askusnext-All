import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Empty, Modal, Spin, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../api/api';
import { pendingWorkApi, type FollowUp, type PendingItem, type PendingWork } from '../api/pendingWork';
import { leaveApi, type TodayStatus } from '../api/leave';
import { ATTENDANCE_CHANGED } from '../lib/location';
import AttendanceReminder from '../components/AttendanceReminder';
import { askClose, askExpiry, suggestExpiry, type Cashback } from '../components/askClose';
import { askComment } from '../components/askComment';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import PendingWorkList, { leftToDo } from '../components/PendingWorkList';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Everything the signed-in person still has to do. Ticking an item completes it, and it leaves the list. Check in or Check out is on top until it is marked. */
export default function PendingWorkPage({ attendance = false }: { attendance?: boolean }) {
  const navigate = useNavigate();
  const [work, setWork] = useState<PendingWork | null>(null);
  const [error, setError] = useState('');
  const [today, setToday] = useState<TodayStatus | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setWork(await pendingWorkApi.mine()); setError(''); } catch (e) { setError(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const loadToday = useCallback(() => { if (attendance) leaveApi.today().then(setToday).catch(() => undefined); }, [attendance]);
  useEffect(() => {
    loadToday();
    window.addEventListener(ATTENDANCE_CHANGED, loadToday); // marked in the daily popup or on the Attendance tab
    return () => window.removeEventListener(ATTENDANCE_CHANGED, loadToday);
  }, [loadToday]);
  // Work completed anywhere else (its own page, the board, by someone else) leaves this list by itself.
  useLiveRefresh(() => { loadToday(); if (!busyId) void load(); });

  const complete = async (i: PendingItem) => {
    const closing = i.status === 'Resolved'; // an Admin finishing it for good
    // Money still to come in, or details missing: the server would refuse, so say what is left instead.
    if (i.blocker) {
      Modal.confirm({ title: `${i.vehicle || i.ticketNumber} cannot be ${closing ? 'closed' : 'completed'} yet`, content: i.blocker, okText: 'Open work item', cancelText: 'Close', onOk: () => navigate(`/tickets/${i.id}`) });
      return;
    }
    let note = '';
    let renewalDate: string | undefined;
    let cashback: Cashback | undefined;
    if (closing && !['General', 'DailyActivity'].includes(i.ticketType)) {
      const insurance = i.ticketType === 'Insurance';
      const entered = await askClose(`Close ${i.vehicle || i.ticketNumber}`, insurance ? i.newExpiry ?? i.expiry ?? '' : undefined, i.referredBy, !insurance);
      if (!entered) return;
      ({ note, renewalDate, cashback } = entered);
    } else if (i.ticketType === 'Insurance') {
      const entered = await askExpiry(`Complete ${i.vehicle || i.ticketNumber}`, i.newExpiry || suggestExpiry(i.expiry ?? ''));
      if (!entered) return;
      ({ note, renewalDate } = entered);
    } else if (i.ticketType !== 'DailyActivity') {
      const entered = await askComment(`${closing ? 'Close' : 'Complete'} ${i.ticketNumber}: ${i.title}`, 2000, true, closing ? 'Close ticket' : 'Completed');
      if (entered === null) return;
      note = entered || (closing ? 'Closed' : 'Completed');
    }
    setBusyId(i.id);
    try {
      await api.updateTicketStatus(i.id, closing ? 'Closed' : 'Resolved', note, cashback, renewalDate);
      message.success(`${i.ticketNumber} ${closing ? 'closed' : 'completed'}`);
    } catch (e) { message.error(errText(e)); }
    await load();
    setBusyId(null);
  };

  const followUp = async (f: FollowUp, done: boolean) => {
    setBusyId(f.id);
    try { await pendingWorkApi.followUp(f.id, done); } catch (e) { message.error(errText(e)); }
    await load();
    setBusyId(null);
  };

  const left = work && leftToDo(work);
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>Pending Work</h2>
          <p style={{ margin: 0, color: '#111827', fontSize: 15 }}>{work?.canComplete === false ? 'The Askus team completes your work items; they leave this list by themselves.' : 'Tick an item when it is completed. Work completed anywhere else leaves this list by itself.'} An insurance follow-up comes back the next day until the customer renews.</p>
        </div>
        <Button style={{ flexShrink: 0 }} icon={<ReloadOutlined />} aria-label="Refresh" onClick={() => void load()} />
      </div>
      {today && <AttendanceReminder today={today} onChanged={loadToday} />}
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      {!work && !error && <Spin size="large" style={{ display: 'block', margin: '80px auto' }} />}
      {left === 0 && <Empty description="Nothing pending. All done!" style={{ margin: '40px 0' }} />}
      {work && <PendingWorkList work={work} onItem={work.canComplete ? (i) => void complete(i) : undefined} onFollowUp={(f, done) => void followUp(f, done)} busyId={busyId} />}
    </div>
  );
}
