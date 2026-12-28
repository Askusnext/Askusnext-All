import React, { useMemo, useState } from 'react';
import { daysToExpiry, policyExpiry } from '../lib/policyExpiry';
import { askComment } from '../components/askComment';
import { Button, Select, Spin, message } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useTickets } from '../hooks';
import { api } from '../api/mockApi';
import { PriorityTag, statusLabel } from '../components/shared';
import NewWorkItemButton from '../components/NewWorkItemButton';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';
import type { TicketStatus, TicketType } from '../types';
import { askClose, askExpiry, suggestExpiry } from '../components/askClose';
import { askLost } from '../components/askLost';
import { ownerProblem, ticketClosureProblem, ticketLostProblem, ticketResolveProblem } from '../lib/ticketClosure';

const COLS: { key: TicketStatus; label: string; dot: string }[] = [
  { key: 'Open',             label: 'Open',              dot: '#2563eb' }, // blue
  { key: 'InProgress',       label: 'In progress',       dot: '#ea580c' }, // orange
  { key: 'AwaitingResponse', label: 'Awaiting response', dot: '#ca8a04' }, // yellow
  { key: 'Resolved',         label: 'Resolved',          dot: '#0d9488' }, // teal
  { key: 'Closed',           label: 'Closed',            dot: '#16a34a' }, // green
  { key: 'Reopened',         label: 'Reopened',          dot: '#dc2626' }, // red
  { key: 'Lost',             label: 'Lost',              dot: '#64748b' }, // grey
];

// The board starts over every Sunday: a ticket that is still open carries forward no matter how old it is, but a
// closed one only shows in the Closed column until the Sunday after it was closed, so the board doesn't pile up.
function sundayStartOfThisWeek(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay()); // Sun=0 ... Sat=6
  return d;
}

const CATEGORIES: { value: TicketType; label: string }[] = [
  { value: 'Insurance', label: 'Insurance' }, { value: 'Loans', label: 'Loans' }, { value: 'CCBillPayment', label: 'CC Bill Payment' }, { value: 'CCSwipe', label: 'CC Swipe' }, { value: 'O2Taxi', label: 'O2 Taxi' }, { value: 'General', label: 'General' },
  { value: 'DailyActivity', label: 'Daily activity' }, { value: 'Support', label: 'Support' },
];

export default function BoardPage() {
  const isAdmin = isAdminRole(useAppSelector((s) => s.auth.user?.role));
  const [agentFilter, setAgentFilter] = useState('');
  const [category, setCategory] = useState<TicketType | ''>('');
  const { data, loading, refetch } = useTickets({ pageSize: 100, ...(category ? { ticketType: category } : {}) });
  const navigate = useNavigate();
  // A card dropped on another column shows there straight away; if the server refuses, it snaps back.
  const [moved, setMoved] = useState<Record<string, TicketStatus>>({});
  const [dragging, setDragging] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<TicketStatus | null>(null);

  // Dropping a card on Closed shows it there right away: back-date its closedAt to now, locally, until the refetch
  // brings back the server's real value (otherwise it would briefly vanish — this week's filter needs a closedAt).
  const tickets = useMemo(() => (data?.data ?? []).map(t => ({
    ...t,
    status: moved[t.id] ?? t.status,
    closedAt: ['Closed', 'Lost'].includes(moved[t.id]) ? new Date().toISOString() : t.closedAt,
  })), [data, moved]);
  const agents = useMemo(() => [...new Set((data?.data ?? []).map(t => t.assignedToName).filter((n): n is string => !!n))], [data]);
  const weekStart = useMemo(() => sundayStartOfThisWeek(), []);
  const byStatus = (s: TicketStatus) => tickets.filter(t => {
    if (t.status !== s || (agentFilter && t.assignedToName !== agentFilter)) return false;
    if (s === 'Closed' || s === 'Lost') { const closedAt = t.closedAt ? new Date(t.closedAt) : null; return Boolean(closedAt && closedAt >= weekStart); }
    return true;
  });

  const drop = async (status: TicketStatus) => {
    const id = dragging;
    setDragging(null); setOverCol(null);
    const t = tickets.find(x => x.id === id);
    if (!id || !t || t.status === status) return;
    if (status === 'Closed' || status === 'Resolved' || status === 'Lost') {
      const problem = status === 'Lost' ? ticketLostProblem(t) : (status === 'Closed' ? ticketClosureProblem(t, isAdmin) : ticketResolveProblem(t)) ?? ownerProblem(t, isAdmin);
      if (problem) { message.error(problem); return; }
    }
    const closing = status === 'Closed' && !['General', 'DailyActivity'].includes(t.ticketType);
    const closed = closing ? await askClose(`Close ${t.ticketNumber}`, t.ticketType === 'Insurance' ? t.newPolicy?.expiryDate ?? t.policy?.expiryDate ?? '' : undefined, t.referredByName, t.ticketType !== 'Insurance') : null;
    const resolving = status === 'Resolved' && t.ticketType === 'Insurance';
    const resolved = resolving ? await askExpiry(`Resolve ${t.ticketNumber}`, t.newPolicy?.expiryDate || suggestExpiry(t.policy?.expiryDate ?? '')) : null;
    const completingDaily = t.ticketType === 'DailyActivity' && (status === 'Resolved' || status === 'Closed');
    // A completed daily activity closes straight away: no comment box.
    const note = status === 'Lost' ? await askLost(t.ticketNumber) : closing ? closed?.note : resolving ? resolved?.note : completingDaily && status === 'Closed' ? ''
      : await askComment(`Move ${t.ticketNumber} to ${statusLabel(status, t.ticketType)}`, 2000, completingDaily);
    if (note == null || (!note && !completingDaily)) return;
    setMoved(m => ({ ...m, [id]: status }));
    try {
      await api.updateTicketStatus(id, status, note, closed?.cashback, closed?.renewalDate ?? resolved?.renewalDate);
      message.success(`${t.ticketNumber} moved to ${COLS.find(c => c.key === status)?.label}`);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not move the work item');
    } finally {
      await refetch();
      setMoved(m => { const { [id]: _drop, ...rest } = m; return rest; });
    }
  };

  return (
    <div className="board">
      <div className="board-head">
        <div>
          <span className="erp-eyebrow">Team</span>
          <h1>Work item board</h1>
          <p>{data?.total ?? 0} tickets · drag a card into another column to change its status</p>
        </div>
        <div className="board-tools">
          <Select placeholder="All categories" allowClear style={{ width:170 }} value={category || undefined}
            onChange={(v) => setCategory(v ?? '')} options={CATEGORIES} aria-label="Filter by category" />
          <Select placeholder="All agents" allowClear style={{ width:170 }} onChange={(v) => setAgentFilter(v ?? '')}
            options={agents.map(a => ({ value:a, label:a }))} aria-label="Filter by agent" />
          <NewWorkItemButton />
        </div>
      </div>

      {loading && !data ? <Spin size="large" style={{ display:'block', margin:'80px auto' }} /> : (
        <div className="board-scroll">
          <div className="board-cols" style={{ gridTemplateColumns:`repeat(${COLS.length}, minmax(230px, 1fr))`, minWidth: COLS.length * 242 }}>
            {COLS.map(col => {
              const list = byStatus(col.key);
              return (
                <div key={col.key}
                  className={`board-col${overCol === col.key ? ' is-over' : ''}`}
                  style={{ ['--col' as string]: col.dot }}
                  onDragOver={(e) => { e.preventDefault(); setOverCol(col.key); }}
                  onDragLeave={() => setOverCol(c => (c === col.key ? null : c))}
                  onDrop={(e) => { e.preventDefault(); void drop(col.key); }}>
                  <div className="board-col-head">
                    <span><i aria-hidden />{col.label}{(col.key === 'Closed' || col.key === 'Lost') && <small className="board-col-hint"> · this week</small>}</span>
                    <b>{list.length}</b>
                  </div>
                  <div className="board-col-body">
                    {list.length === 0 && <div className="board-empty">Drop a work item here</div>}
                    {list.map(t => {
                      const expiry = policyExpiry(t);
                      const days = expiry ? daysToExpiry(expiry) : Infinity;
                      return (
                        <div key={t.id} role="button" tabIndex={0} draggable={t.canEdit !== false}
                          className={`board-card prio-${String(t.priority).toLowerCase()}${dragging === t.id ? ' is-dragging' : ''}`}
                          onDragStart={(e) => { setDragging(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }}
                          onDragEnd={() => { setDragging(null); setOverCol(null); }}
                          onClick={() => navigate(`/tickets/${t.id}`)}
                          onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/tickets/${t.id}`); }}>
                          <div className="board-card-status"><i aria-hidden />{statusLabel(col.key, t.ticketType)}</div>
                          <div className="board-card-meta"><span>{t.ticketNumber}</span><span>{t.ticketType}</span></div>
                          <div className="board-card-title">{t.title}</div>
                          <div className="board-card-sub">{[t.vehicleRegNo, t.customerName].filter(Boolean).join(' · ')}</div>
                          {expiry && t.ticketType === 'Insurance' && (
                            <div className={`board-card-expiry${days < 0 ? ' is-bad' : ''}`}
                              style={days > 30 ? { background: '#f1f5f9', color: '#334155' } : undefined}>
                              {days < 0 ? `Expired ${Math.abs(days)}d ago` : days === 0 ? 'Policy expires today' : `Policy expires in ${days}d`}
                              <span style={{ marginLeft: 6, fontWeight: 500 }}>({new Date(expiry).toLocaleDateString('en-GB')})</span>
                            </div>
                          )}
                          <div className="board-card-foot">
                            <PriorityTag priority={t.priority} />
                            {t.assignedToName && <span className="board-avatar" title={t.assignedToName}>{t.assignedToName.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()}</span>}
                          </div>
                        </div>
                      );
                    })}
                    <NewWorkItemButton type="text" className="board-add" label="Add work item" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
