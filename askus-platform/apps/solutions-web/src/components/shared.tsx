import type { ReactNode } from 'react';
import { daysToExpiry } from '../lib/policyExpiry';
import type { TicketStatus, Priority, InsuranceStatus, PaymentStatus } from '../types';

// A sharp, bold pill: a tinted background behind solid, dark-enough text — reads clearly at a glance instead of
// the washed-out look of a plain preset tag, and the same hex is reused for a status's color everywhere (table
// rows, cards, the board) so a status always looks the same color across the app.
export function Pill({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 999,
      background: `${color}1A`, border: `1px solid ${color}40`, color,
      fontWeight: 800, fontSize: 14, letterSpacing: '.01em', whiteSpace: 'nowrap', lineHeight: 1.4,
    }}>
      {children}
    </span>
  );
}

// ── Status badge ─────────────────────────────────────────────────────────────
export const STATUS_COLOR: Record<TicketStatus, string> = {
  Open: '#2563eb', InProgress: '#ea580c', AwaitingResponse: '#ca8a04', Resolved: '#0d9488', Closed: '#16a34a', Reopened: '#dc2626', Lost: '#64748b',
};
const STATUS_LABEL: Record<TicketStatus, string> = {
  Open: 'Open', InProgress: 'In progress', AwaitingResponse: 'Awaiting response', Resolved: 'Resolved', Closed: 'Closed', Reopened: 'Reopened', Lost: 'Lost / Not interested',
};
export const STATUS_OPTIONS = (Object.keys(STATUS_LABEL) as TicketStatus[]).map((value) => ({ value, label: STATUS_LABEL[value] }));

/** A daily activity is either done or not: its Closed and Reopened stages are worded that way. */
export const statusLabel = (status: TicketStatus, ticketType?: string) =>
  ticketType === 'DailyActivity' && status === 'Closed' ? 'Completed'
    : ticketType === 'DailyActivity' && status === 'Reopened' ? 'Reopened (not completed)' : STATUS_LABEL[status];

export function StatusBadge({ status, ticketType }: { status: TicketStatus; ticketType?: string }) {
  return <Pill color={STATUS_COLOR[status]}>{statusLabel(status, ticketType)}</Pill>;
}

// ── Priority tag ─────────────────────────────────────────────────────────────
const PRIORITY_COLOR: Record<Priority, string> = { Critical: '#db2777', High: '#dc2626', Medium: '#d97706', Low: '#16a34a' };

export function PriorityTag({ priority }: { priority: Priority }) {
  return <Pill color={PRIORITY_COLOR[priority]}>{priority}</Pill>;
}

// ── Expiry tag ───────────────────────────────────────────────────────────────
export function ExpiryTag({ date }: { date?: string | null }) {
  if (!date || Number.isNaN(new Date(date).getTime())) return <span style={{ color: '#111827', fontWeight: 600 }}>—</span>;
  const days = daysToExpiry(date);
  const color = days < 0 ? '#dc2626' : days <= 10 ? '#dc2626' : days <= 30 ? '#ea580c' : days <= 60 ? '#2563eb' : '#16a34a';
  const label = days < 0 ? `Expired ${Math.abs(days)}d ago` : days === 0 ? 'Expires today' : `${days}d left`;
  return <Pill color={color}>{label}</Pill>;
}

// ── Insurance status ─────────────────────────────────────────────────────────
const INS_COLOR: Record<InsuranceStatus, string> = {
  Active: '#16a34a', ExpiringSoon: '#ea580c', Expired: '#dc2626', Cancelled: '#64748b', NewPolicy: '#2563eb',
};

export function InsuranceStatusTag({ status }: { status: InsuranceStatus }) {
  return <Pill color={INS_COLOR[status]}>{status}</Pill>;
}

// ── Payment status ───────────────────────────────────────────────────────────
const PAY_COLOR: Record<PaymentStatus, string> = {
  Pending: '#ea580c', Paid: '#16a34a', Partial: '#2563eb', Refunded: '#7c3aed',
};

export function PaymentStatusTag({ status }: { status: PaymentStatus }) {
  return <Pill color={PAY_COLOR[status]}>{status}</Pill>;
}

// ── Document status dot ──────────────────────────────────────────────────────
export function DocStatus({ has, label }: { has: boolean; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '5px 0', borderBottom: '0.5px solid #f0f0f0', fontSize: 14 }}>
      <span style={{ color: '#111827', fontWeight: 600 }}>{label}</span>
      <Pill color={has ? '#16a34a' : '#dc2626'}>{has ? 'Attached' : 'Missing'}</Pill>
    </div>
  );
}

// ── Workflow steps ───────────────────────────────────────────────────────────
const STEPS: { key: TicketStatus; label: string }[] = [
  { key: 'Open', label: 'Open' },
  { key: 'InProgress', label: 'In progress' },
  { key: 'AwaitingResponse', label: 'Awaiting response' },
  { key: 'Resolved', label: 'Resolved' },
  { key: 'Closed', label: 'Closed' },
];

export function WorkflowSteps({ current }: { current: TicketStatus }) {
  if (current === 'Lost') return <StatusBadge status="Lost" />;
  const idx = Math.max(0, STEPS.findIndex(s => s.key === (current === 'Reopened' ? 'InProgress' : current)));
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {STEPS.map((step, i) => (
        <div key={step.key} style={{ display: 'flex', alignItems: 'center', flex: i < STEPS.length - 1 ? 1 : 'none' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 48 }}>
            <div style={{
              width: 22, height: 22, borderRadius: '50%',
              background: i < idx ? '#52c41a' : i === idx ? '#1677ff' : '#f0f0f0',
              border: `2px solid ${i < idx ? '#52c41a' : i === idx ? '#1677ff' : '#d9d9d9'}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {i < idx && <span style={{ color: '#fff', fontSize: 12 }}>✓</span>}
            </div>
            <span style={{ fontSize: 12, color: i === idx ? '#1e40af' : i < idx ? '#166534' : '#475569', fontWeight: i === idx ? 600 : 400, textAlign: 'center', lineHeight: 1.25 }}>
              {step.label}
            </span>
          </div>
          {i < STEPS.length - 1 && (
            <div style={{ flex: 1, height: 2, background: i < idx ? '#52c41a' : '#f0f0f0', marginBottom: 14, marginLeft: 2, marginRight: 2 }} />
          )}
        </div>
      ))}
    </div>
  );
}

// ── Avatar initials ──────────────────────────────────────────────────────────
export function AvatarInitials({ name, size = 28, bg = '#E6F1FB', color = '#0C447C' }: { name: string; size?: number; bg?: string; color?: string }) {
  const initials = name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: bg, color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.38, fontWeight: 600, flexShrink: 0 }}>
      {initials}
    </div>
  );
}
