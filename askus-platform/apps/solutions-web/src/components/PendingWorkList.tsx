import type { ReactNode } from 'react';
import { Checkbox, Tag, Typography } from 'antd';
import { Link } from 'react-router-dom';
import type { FollowUp, PendingItem, PendingWork } from '../api/pendingWork';
import { PriorityTag, StatusBadge } from './shared';
import { typeLabel } from './workItemTypes';

const dmy = (d: string) => d.slice(0, 10).split('-').reverse().join('/');
const istDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** How many things are left to do. */
export const leftToDo = (w: PendingWork) => { const s = sectionsOf(w); return s.toClose.length + s.pending.length + s.open.length + s.followUps.length; };

/** The work split the way it is shown: resolved work to close (Admins), started and not finished, given but not started, and renewal customers still to call today. */
export const sectionsOf = (w: PendingWork) => ({
  toClose: w.toClose,
  pending: w.items.filter((i) => i.status !== 'Open'),
  open: w.items.filter((i) => i.status === 'Open'),
  followUps: w.followUps.filter((f) => !f.done),
  called: w.followUps.filter((f) => f.done),
});

function Expiry({ date, day }: { date: string; day: string }) {
  const left = daysBetween(day, date);
  return <Tag color={left < 0 ? 'red' : left <= 7 ? 'volcano' : 'orange'}>{left < 0 ? 'Expired' : 'Expires'} {dmy(date)}{left < 0 ? ` (${-left}d ago)` : left === 0 ? ' (today)' : ` (${left}d left)`}</Tag>;
}

const Phone = ({ mobile }: { mobile: string }) => (mobile ? <a href={`tel:${mobile}`}>{mobile}</a> : null);

/** One of an item's two lines. Phones wrap it instead of cutting it (erp.css). */
const Line = ({ hover, children }: { hover?: string; children: ReactNode }) => <div className="pw-line" title={hover || undefined}>{children}</div>;

function Row({ tick, name, children }: { tick?: { done: boolean; onChange: (done: boolean) => void; busy: boolean }; name: string; children: ReactNode }) {
  return (
    <li style={{ display: 'flex', gap: 12, padding: '8px 12px', borderBottom: '1px solid #eef2f7' }}>
      {tick && <Checkbox aria-label={`Completed: ${name}`} checked={tick.done} disabled={tick.busy} onChange={(e) => tick.onChange(e.target.checked)} />}
      <div style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere', opacity: tick?.done ? 0.6 : 1 }}>{children}</div>
    </li>
  );
}

function Section({ title, count, color, children }: { title: string; count: number; color: string; children: ReactNode }) {
  if (!count) return null;
  return (
    <section style={{ marginBottom: 20 }}>
      <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>{title} <Tag color={color}>{count}</Tag></h3>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff' }}>{children}</ul>
    </section>
  );
}

interface Props {
  work: PendingWork;
  /** Left out where the list is only read (the daily popup). */
  onItem?: (item: PendingItem) => void;
  onFollowUp?: (f: FollowUp, done: boolean) => void;
  busyId?: string | null;
  /** Called when a work item's link is used. */
  onOpen?: () => void;
}

/** One person's pending work with its details; the vehicle number comes first. */
export default function PendingWorkList({ work, onItem, onFollowUp, busyId, onOpen }: Props) {
  const { toClose, pending, open, followUps, called } = sectionsOf(work);
  const item = (i: PendingItem) => {
    const resolved = i.status === 'Resolved';
    const age = daysBetween(istDay((resolved && i.resolvedAt) || i.createdAt), work.day);
    const about = [i.vehicle && i.title, i.vehicleName, i.insurer].filter(Boolean).join(' · ');
    return (
      <Row key={i.id} name={i.ticketNumber} tick={onItem && { done: false, busy: busyId === i.id, onChange: () => onItem(i) }}>
        <Line><strong>{i.vehicle || i.title}</strong> · <Link to={`/tickets/${i.id}`} onClick={onOpen}>{i.ticketNumber}</Link> <StatusBadge status={i.status} ticketType={i.ticketType} /> <PriorityTag priority={i.priority} /> {i.customer}{i.customer && i.mobile && ' · '}<Phone mobile={i.mobile} /></Line>
        {/* What matters most comes first: a line too long for the screen is cut at its end, and shown whole on hover. */}
        <Line hover={[i.blocker && `Still to do: ${i.blocker}`, about, i.notes].filter(Boolean).join('\n')}>
          {typeLabel(i.ticketType)} <Tag color={age >= 3 ? 'red' : 'default'}>{age <= 0 ? `${resolved ? 'Resolved' : 'Opened'} today` : resolved ? `Resolved ${age} day${age > 1 ? 's' : ''} ago` : `Open for ${age} day${age > 1 ? 's' : ''}`}</Tag>
          {i.expiry && <Expiry date={i.expiry} day={work.day} />}
          {i.dueDate && istDay(i.dueDate) !== i.expiry && <Tag>Due {dmy(istDay(i.dueDate))}</Tag>}
          {resolved && `Handled by ${i.assignedTo || 'nobody yet'}`}
          {i.blocker && <span style={{ color: '#b45309' }}>{resolved && ' · '}Still to do: {i.blocker.split('. ')[0]}</span>}
          {about && ` · ${about}`}
          {i.notes && <Typography.Text type="secondary"> · {i.notes}</Typography.Text>}
        </Line>
      </Row>
    );
  };
  const followUp = (f: FollowUp) => (
    <Row key={f.id} name={f.vehicle} tick={onFollowUp && { done: f.done, busy: busyId === f.id, onChange: (done) => onFollowUp(f, done) }}>
      <Line><strong>{f.vehicle}</strong>{f.openId && <> · <Link to={`/tickets/${f.openId}`} onClick={onOpen}>Open work item</Link></>} · {f.customer}{f.mobile && ' · '}<Phone mobile={f.mobile} /></Line>
      <Line>{f.expiry && <Expiry date={f.expiry} day={work.day} />}{[f.insurer, f.partner && `referred by ${f.partner}`, f.handledBy && `${f.handledBy} is working on this renewal`].filter(Boolean).join(' · ')}</Line>
    </Row>
  );
  return (
    <>
      <Section title="Resolved: waiting for you to close" count={toClose.length} color="purple">{toClose.map(item)}</Section>
      <Section title="Pending work" count={pending.length} color="gold">{pending.map(item)}</Section>
      <Section title="Insurance follow-ups for today" count={followUps.length} color="volcano">{followUps.map(followUp)}</Section>
      <Section title={work.canComplete ? 'Open work items assigned to you' : 'Your open work items'} count={open.length} color="blue">{open.map(item)}</Section>
      {onFollowUp && <Section title="Followed up today" count={called.length} color="green">{called.map(followUp)}</Section>}
    </>
  );
}
