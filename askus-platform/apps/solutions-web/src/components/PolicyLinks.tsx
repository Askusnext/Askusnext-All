import { Button, Card, Tag } from 'antd';
import { LinkOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import type { LinkedRequest, PolicySummary, Ticket, TicketStatus } from '../types';
import { StatusBadge } from './shared';

const STATE: Record<PolicySummary['state'], [string, string]> = {
  active: ['success', 'In force'], upcoming: ['processing', 'Not started'], expired: ['error', 'Expired'], pending: ['warning', 'Not issued'],
};
const day = (v: string) => dayjs(v).format('DD/MM/YYYY');

/** One policy in two lines: which work item and customer, then the insurer, number and dates. */
export function PolicyCard({ policy: p, chosen, onOpen }: { policy: PolicySummary; chosen?: boolean; onOpen?: () => void }) {
  const [color, label] = STATE[p.state];
  return (
    <div className={`pol-card${chosen ? ' is-chosen' : ''}`}>
      <div className="pol-head">
        <strong><LinkOutlined /> {p.ticketNumber}</strong>
        <Tag bordered={false} color={color} style={{ margin: 0 }}>{label}</Tag>
        {onOpen && <Button size="small" onClick={onOpen}>Open {p.ticketNumber}</Button>}
      </div>
      <div>{[p.customerName, p.vehicleName, p.vehicleRegNo].filter(Boolean).join(' · ')}</div>
      <div className="pol-sub">
        {[p.insurer, p.policyNumber && `Policy ${p.policyNumber}`, p.startDate && p.expiryDate ? `${day(p.startDate)} to ${day(p.expiryDate)}` : p.expiryDate && `Expires ${day(p.expiryDate)}`].filter(Boolean).join(' · ')}
      </div>
    </div>
  );
}

/** Opens the form for a new endorsement or claim on this vehicle, already linked. */
const newRequest = (about: 'Endorsement' | 'Claim') => `/tickets/new?type=Support&about=${about}`;

function RequestRow({ r }: { r: LinkedRequest }) {
  const navigate = useNavigate();
  return (
    <div className="pol-row">
      <div className="pol-head">
        {r.canOpen ? <Button type="link" size="small" style={{ padding: 0 }} onClick={() => navigate(`/tickets/${r.id}`)}>{r.ticketNumber}</Button> : <strong>{r.ticketNumber}</strong>}
        <span>{(r.category ?? 'Support').replace(/([a-z])([A-Z])/g, '$1 $2')}</span>
        <StatusBadge status={r.status as TicketStatus} ticketType="Support" />
      </div>
      {r.summary && <div className="pol-sum">{r.summary}</div>}
      <div className="pol-sub">{[day(r.createdAt), r.assignedToName, r.otherPolicy && `on ${r.otherPolicy}`].filter(Boolean).join(' · ')}</div>
    </div>
  );
}

/** Beside a work item: the policy a support item is about, or everything raised on an insurance item's vehicle. */
export default function PolicyLinks({ ticket, canCreate }: { ticket: Ticket; canCreate: boolean }) {
  const navigate = useNavigate();
  if (ticket.ticketType === 'Insurance') {
    const list = ticket.linkedRequests ?? [];
    if (!list.length && !canCreate) return null;
    const start = (about: 'Endorsement' | 'Claim') => navigate(newRequest(about), { state: { vehicleRegNo: ticket.vehicleRegNo, linkedTicketId: ticket.id } });
    return (
      <Card size="small" title={`Endorsements & claims${list.length ? ` (${list.length})` : ''}`} style={{ borderRadius: 10 }}>
        {list.length === 0 && <div className="pol-sub">None for this vehicle yet.</div>}
        {list.map((r) => <RequestRow key={r.id} r={r} />)}
        {canCreate && ticket.vehicleRegNo && (
          <div className="pol-actions">
            <Button size="small" icon={<PlusOutlined />} onClick={() => start('Endorsement')}>Endorsement</Button>
            <Button size="small" icon={<PlusOutlined />} onClick={() => start('Claim')}>Claim</Button>
          </div>
        )}
      </Card>
    );
  }
  const p = ticket.linkedPolicy;
  if (!p) return null;
  return (
    <Card size="small" title="Insurance work item" style={{ borderRadius: 10 }}>
      <PolicyCard policy={p} onOpen={p.canOpen ? () => navigate(`/tickets/${p.ticketId}`) : undefined} />
    </Card>
  );
}
