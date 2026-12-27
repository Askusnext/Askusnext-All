import React from 'react';
import { Button, Card, Spin, Tag, message } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useTickets } from '../hooks';
import { api } from '../api/mockApi';
import { typeLabel } from '../components/workItemTypes';
import type { Ticket } from '../types';

/** A short line identifying the draft, pulled from whatever of the raw form was filled in so far. */
function draftSummary(t: Ticket): string {
  const d = (t.draftFormData ?? {}) as Record<string, unknown>;
  const bits = [d.vehicleRegNo, d.ownerName, d.generalRequestTitle, d.dailyTaskTitle, d.supportIssueSummary, d.taxiIssueSummary]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return bits.join(' · ') || 'Untitled draft';
}

/** How long is left before the 48h window closes, in plain words. */
function timeLeft(expiresAt?: string | null): string {
  if (!expiresAt) return '—';
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 'Expired';
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${minutes}m left` : `${minutes}m left`;
}

export default function DraftsPage() {
  const navigate = useNavigate();
  const { data, loading, refetch } = useTickets({ drafts: true, page: 1, pageSize: 100 });

  const discard = async (t: Ticket) => {
    try {
      await api.discardDraft(t.id);
      message.success('Draft discarded.');
      refetch();
    } catch {
      message.error('Failed to discard draft');
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ margin: 0 }}>Drafts</h2>
          <p style={{ margin: 0, color: '#111827', fontSize: 15 }}>
            {data?.total ?? 0} saved draft{data?.total === 1 ? '' : 's'} — each is removed automatically 48 hours after it was first saved.
          </p>
        </div>
        <Button onClick={() => navigate('/tickets')}>Back to Work Items</Button>
      </div>

      <Card style={{ borderRadius: 10 }} styles={{ body: { padding: 0 } }}>
        {loading ? <Spin style={{ display: 'block', margin: 40, textAlign: 'center' }} /> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="m-cards" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  {['Draft', 'Type', 'Details', 'Expires', 'Actions'].map((h) => (
                    <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 13, fontWeight: 800, color: '#1e293b', textTransform: 'uppercase', letterSpacing: '.04em' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(data?.data ?? []).length === 0 && (
                  <tr><td colSpan={5} style={{ padding: '32px 14px', textAlign: 'center', color: '#475569', fontSize: 15 }}>No drafts saved right now.</td></tr>
                )}
                {(data?.data ?? []).map((t) => (
                  <tr key={t.id} style={{ borderBottom: '1px solid #f0f0f0', cursor: 'pointer' }}
                    onClick={() => navigate(`/tickets/${t.id}/edit`)}>
                    <td style={{ padding: '10px 14px' }}><span style={{ color: '#1d4ed8', fontWeight: 800, fontSize: 14 }}>{t.ticketNumber}</span></td>
                    <td style={{ padding: '10px 14px', fontWeight: 600, fontSize: 14, color: '#1e293b' }}>{typeLabel(t.ticketType)}</td>
                    <td style={{ padding: '10px 14px', fontSize: 14, color: '#111827' }}>{draftSummary(t)}</td>
                    <td style={{ padding: '10px 14px' }}><Tag color={new Date(t.draftExpiresAt ?? 0).getTime() - Date.now() < 6 * 3_600_000 ? 'orange' : 'default'}>{timeLeft(t.draftExpiresAt)}</Tag></td>
                    <td style={{ padding: '10px 14px' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <Button size="small" type="primary" onClick={() => navigate(`/tickets/${t.id}/edit`)}>Resume</Button>
                        <Button size="small" danger onClick={() => discard(t)}>Discard</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
