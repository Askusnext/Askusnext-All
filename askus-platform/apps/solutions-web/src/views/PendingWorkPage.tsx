import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Empty, Modal, Spin, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import api from '../api/api';
import { pendingWorkApi, type FollowUp, type PendingItem, type PendingWork } from '../api/pendingWork';
import { askExpiry, suggestExpiry } from '../components/askClose';
import { askComment } from '../components/askComment';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import PendingWorkList, { sectionsOf } from '../components/PendingWorkList';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Everything the signed-in person still has to do. Ticking an item completes it, and it leaves the list. */
export default function PendingWorkPage() {
  const navigate = useNavigate();
  const [work, setWork] = useState<PendingWork | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setWork(await pendingWorkApi.mine()); setError(''); } catch (e) { setError(errText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Work completed anywhere else (its own page, the board, by someone else) leaves this list by itself.
  useLiveRefresh(() => { if (!busyId) void load(); });

  const complete = async (i: PendingItem) => {
    // Money still to come in, or details missing: the server would refuse, so say what is left instead.
    if (i.blocker) {
      Modal.confirm({ title: `${i.vehicle || i.ticketNumber} cannot be completed yet`, content: i.blocker, okText: 'Open work item', cancelText: 'Close', onOk: () => navigate(`/tickets/${i.id}`) });
      return;
    }
    let note = '';
    let renewalDate: string | undefined;
    if (i.ticketType === 'Insurance') {
      const entered = await askExpiry(`Complete ${i.vehicle || i.ticketNumber}`, i.newExpiry || suggestExpiry(i.expiry ?? ''));
      if (!entered) return;
      ({ note, renewalDate } = entered);
    } else if (i.ticketType !== 'DailyActivity') {
      const entered = await askComment(`Complete ${i.ticketNumber}: ${i.title}`, 2000, true, 'Completed');
      if (entered === null) return;
      note = entered || 'Completed';
    }
    setBusyId(i.id);
    try {
      await api.updateTicketStatus(i.id, 'Resolved', note, undefined, renewalDate);
      message.success(`${i.ticketNumber} completed`);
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

  const left = work && (({ pending, open, followUps }) => pending.length + open.length + followUps.length)(sectionsOf(work));
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>Pending Work</h2>
          <p style={{ margin: 0, color: '#111827', fontSize: 15 }}>{work?.canComplete === false ? 'The Askus team completes your work items; they leave this list by themselves.' : 'Tick an item when it is completed. Work completed anywhere else leaves this list by itself.'} An insurance follow-up comes back the next day until the customer renews.</p>
        </div>
        <Button icon={<ReloadOutlined />} aria-label="Refresh" onClick={() => void load()} />
      </div>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      {!work && !error && <Spin size="large" style={{ display: 'block', margin: '80px auto' }} />}
      {left === 0 && <Empty description="Nothing pending. All done!" style={{ margin: '40px 0' }} />}
      {work && <PendingWorkList work={work} onItem={work.canComplete ? (i) => void complete(i) : undefined} onFollowUp={(f, done) => void followUp(f, done)} busyId={busyId} />}
    </div>
  );
}
