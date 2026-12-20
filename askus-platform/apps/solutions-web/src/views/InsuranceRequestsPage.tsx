import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Drawer, Empty, Input, Select, Space, Table, Tabs, Tag, Typography, message } from 'antd';
import { FileTextOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useAppSelector } from '../store';
import AssignBox from '../components/AssignBox';
import ItemTrail from '../components/ItemTrail';
import { activityApi } from '../api/activity';
import {
  INSURANCE_LIVE, REQUEST_STATUSES, insuranceAdminApi, type InsuranceRequestRow, type RequestStatus,
} from '../api/insuranceAdmin';

const { Title, Text, Paragraph } = Typography;

/** A quiet white card with a small tinted icon and a title; its content sits below. */
function Section({ tone, icon, title, children }: { tone: string; icon: string; title: string; children: React.ReactNode }) {
  return (
    <section className={`td-card tone-${tone}`} style={{ marginBottom: 14 }}>
      <div className="td-card-head"><span className="workspace-module-icon">{icon}</span><span>{title}</span></div>
      {children}
    </section>
  );
}
const Tile = ({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) => (
  <div className={`td-tile${wide ? ' is-wide' : ''}`}><span className="td-tile-label">{label}</span><span className="td-tile-value">{value ?? '—'}</span></div>
);

const STATUS: Record<RequestStatus, { label: string; color: string }> = {
  new: { label: 'New', color: 'blue' },
  contacted: { label: 'Contacted', color: 'geekblue' },
  quoted: { label: 'Quoted', color: 'orange' },
  issued: { label: 'Issued', color: 'green' },
  closed: { label: 'Closed', color: 'default' },
};

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const pretty = (s?: string) => (s ? s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase()) : '—');
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const who = (r: InsuranceRequestRow) => ({
  name: r.kind === 'offline' ? r.applicant?.name ?? '—' : r.name ?? '—',
  mobile: r.kind === 'offline' ? r.applicant?.mobile ?? '' : r.mobile ?? '',
});

function StatusTag({ status }: { status: RequestStatus }) {
  const s = STATUS[status] ?? { label: pretty(status), color: 'default' };
  return <Tag color={s.color}>{s.label}</Tag>;
}

/** Key/value pairs from a loose object, skipping empty values, as a card of tiles. */
function Facts({ title, icon, tone, data }: { title: string; icon: string; tone: string; data?: Record<string, unknown> }) {
  const entries = Object.entries(data ?? {}).filter(([, v]) => v !== '' && v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0));
  if (entries.length === 0) return null;
  return (
    <Section tone={tone} icon={icon} title={title}>
      <div className="td-tiles">
        {entries.map(([k, v]) => <Tile key={k} label={pretty(k)} value={Array.isArray(v) ? v.join(', ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)} />)}
      </div>
    </Section>
  );
}

export default function InsuranceRequestsPage() {
  const [rows, setRows] = useState<InsuranceRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [assignFilter, setAssignFilter] = useState<'all' | 'mine' | 'none'>('all');
  const meId = useAppSelector((s) => s.auth.user)?.id;
  const [kind, setKind] = useState<'offline' | 'upload'>('offline');
  const [open, setOpen] = useState<InsuranceRequestRow | null>(null);
  const [status, setStatus] = useState<RequestStatus>('new');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!INSURANCE_LIVE) return;
    setLoading(true);
    try {
      const list = await insuranceAdminApi.list();
      setRows(list);
      setOpen((cur) => (cur ? list.find((r) => r.id === cur.id) ?? cur : cur));
      setError('');
    } catch (e) { setError(errText(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (open) { setStatus(open.status); setNote(open.adminNote ?? ''); } }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // record that this customer's request was opened
  useEffect(() => {
    if (open) void activityApi.view({ module: 'insurance', entityType: 'insurance_request', entityId: open.id, entityLabel: `${who(open).name} (${open.kind === 'offline' ? open.vehicleType : 'documents'})` });
  }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = search.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) =>
    r.kind === kind && (statusFilter === 'all' || r.status === statusFilter) &&
    (assignFilter === 'all' || (assignFilter === 'mine' ? r.assignedToId === meId : !r.assignedToId)) &&
    (!q || [who(r).name, who(r).mobile, r.vehicle?.regNumber as string, r.vehicle?.makeModel as string, r.type, r.id].some((v) => (v ?? '').toString().toLowerCase().includes(q))),
  ), [rows, kind, statusFilter, assignFilter, meId, q]);

  const count = (s: RequestStatus) => rows.filter((r) => r.status === s).length;
  const stats: { label: string; value: number; filter: string; color: string }[] = [
    { label: 'All requests', value: rows.length, filter: 'all', color: '#64748b' },
    { label: 'New', value: count('new'), filter: 'new', color: '#2563eb' },
    { label: 'Contacted', value: count('contacted'), filter: 'contacted', color: '#4f46e5' },
    { label: 'Quoted', value: count('quoted'), filter: 'quoted', color: '#ea8a0c' },
    { label: 'Issued', value: count('issued'), filter: 'issued', color: '#16a34a' },
  ];

  const save = async () => {
    if (!open) return;
    setSaving(true);
    try {
      await insuranceAdminApi.review(open.id, status, note.trim());
      message.success('Updated');
      await load();
    } catch (e) { message.error(errText(e)); } finally { setSaving(false); }
  };

  const columns: ColumnsType<InsuranceRequestRow> = [
    { title: 'Customer', render: (_, r) => (<div><div style={{ fontWeight: 600 }}>{who(r).name}</div><Text type="secondary" style={{ fontSize: 14 }}>{who(r).mobile}</Text></div>) },
    kind === 'offline'
      ? { title: 'Vehicle', render: (_, r) => (<div><div>{(r.vehicle?.makeModel as string) || '—'}</div><Text type="secondary" style={{ fontSize: 14 }}>{(r.vehicle?.regNumber as string) || 'New vehicle'} · {r.vehicleType}</Text></div>) }
      : { title: 'Document type', render: (_, r) => r.type ?? '—' },
    { title: 'Files', render: (_, r) => r.documents.length },
    { title: 'Working on it', render: (_, r) => (r.assignedToName ? <Tag color={r.assignedToId === meId ? 'blue' : 'default'}>{r.assignedToName}</Tag> : <Text type="secondary">Nobody</Text>) },
    { title: 'Status', dataIndex: 'status', render: (s: RequestStatus) => <StatusTag status={s} /> },
    { title: 'Submitted', dataIndex: 'createdAt', render: when },
  ];

  if (!INSURANCE_LIVE) {
    return (
      <div style={{ padding: 28 }}>
        <Title level={3}>Insurance Requests</Title>
        <Alert type="info" showIcon message="Connect to the backend to see insurance requests"
          description="This screen reads real data from the AskUs API. Create apps/solutions-web/.env.local with NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api, restart the dev server and sign in again." />
      </div>
    );
  }

  return (
    <div style={{ padding: 28 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>Insurance Requests</Title>
          <Text type="secondary">Everything customers submit on the insurance site, live from the database.</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>Refresh</Button>
      </div>
      {error && <Alert type="error" showIcon style={{ marginBottom: 16 }} message="Could not load insurance requests" description={error} />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 16 }}>
        {stats.map((s) => (
          <button key={s.label} type="button" onClick={() => setStatusFilter(s.filter)} aria-pressed={statusFilter === s.filter}
            style={{ textAlign: 'left', padding: '12px 16px', borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit', background: '#fff',
              border: `1px solid ${statusFilter === s.filter ? s.color : '#e8ecf2'}`, boxShadow: statusFilter === s.filter ? `0 0 0 3px ${s.color}22` : '0 1px 2px rgba(15,23,42,.03)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, color: '#64748b' }}>
              <i style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, display: 'inline-block' }} />{s.label}
            </span>
            <div style={{ fontSize: 28, fontWeight: 700, color: '#0f172a', lineHeight: 1.25 }}>{s.value}</div>
          </button>
        ))}
      </div>

      <div style={{ background: '#fff', border: '1px solid #e8ecf2', borderRadius: 14, padding: '14px 18px 6px', boxShadow: '0 1px 2px rgba(15,23,42,.03)' }}>
        <Space style={{ marginBottom: 10 }} wrap>
          <Input.Search placeholder="Search name, mobile, vehicle number" allowClear style={{ width: 320 }} onChange={(e) => setSearch(e.target.value)} />
          <Select value={statusFilter} onChange={setStatusFilter} style={{ width: 170 }}
            options={[{ value: 'all', label: 'All statuses' }, ...REQUEST_STATUSES.map((s) => ({ value: s, label: STATUS[s].label }))]} />
          <Select value={assignFilter} onChange={setAssignFilter} style={{ width: 170 }}
            options={[{ value: 'all', label: 'Everyone\'s items' }, { value: 'mine', label: 'Assigned to me' }, { value: 'none', label: 'Unassigned' }]} />
        </Space>

        <Tabs
          activeKey={kind}
          onChange={(k) => setKind(k as 'offline' | 'upload')}
          items={[
            { key: 'offline', label: `Car & bike quotes (${rows.filter((r) => r.kind === 'offline').length})` },
            { key: 'upload', label: `Documents sent (${rows.filter((r) => r.kind === 'upload').length})` },
          ]}
        />
        <Table<InsuranceRequestRow>
          rowKey="id" loading={loading} columns={columns} dataSource={shown}
          onRow={(r) => ({ onClick: () => setOpen(r), style: { cursor: 'pointer' } })}
          locale={{ emptyText: <Empty description="Nothing here yet" /> }} scroll={{ x: 800 }}
        />
      </div>

      <Drawer open={Boolean(open)} width={720} onClose={() => setOpen(null)} title={open ? <Space>{who(open).name}<StatusTag status={open.status} /></Space> : ''} styles={{ body: { background: '#f8fafc' } }}>
        {open && (
          <>
            <Section tone="blue" icon="🛡️" title="Request">
              <div className="td-tiles">
                <Tile label="Customer" value={who(open).name} />
                <Tile label="Mobile" value={who(open).mobile || '—'} />
                <Tile label="Kind" value={open.kind === 'offline' ? `${pretty(open.vehicleType)} insurance quote` : 'Documents sent'} />
                <Tile label="Submitted" value={when(open.createdAt)} />
                {open.cashbackUpTo ? <Tile label="Cashback up to" value={`₹${open.cashbackUpTo}`} /> : null}
                {open.type ? <Tile label="Document type" value={open.type} /> : null}
              </div>
            </Section>

            <Section tone="purple" icon="✅" title="Assign and update">
              <AssignBox assignedToId={open.assignedToId} assignedToName={open.assignedToName}
                onAssign={async (id) => { await insuranceAdminApi.assign(open.id, id); await load(); }} />
              <Space direction="vertical" style={{ width: '100%', marginBottom: 10 }}>
                <Select value={status} onChange={setStatus} style={{ width: 200 }} options={REQUEST_STATUSES.map((s) => ({ value: s, label: STATUS[s].label }))} />
                <Input.TextArea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for your team (the customer can see this too)" />
                <Button type="primary" loading={saving} disabled={status === open.status && note.trim() === (open.adminNote ?? '')} onClick={() => void save()}>Save</Button>
                {open.updatedBy && <Text type="secondary" style={{ fontSize: 13.5 }}>Last updated by {open.updatedBy}, {when(open.updatedAt)}</Text>}
              </Space>
            </Section>

            <Section tone="pink" icon="📎" title="Documents">
              {open.documents.length === 0 ? <Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>No files attached.</Text> : (
                <Table size="small" pagination={false} rowKey="key" dataSource={open.documents} showHeader={false} style={{ marginBottom: 8 }}
                  columns={[
                    { title: 'File', render: (_, d) => (<div>{d.name}<br /><Text type="secondary" style={{ fontSize: 13.5 }}>{d.kind === 'rc' ? 'RC · ' : d.kind === 'policy' ? 'Previous policy · ' : ''}{kb(d.size)}</Text></div>) },
                    { title: '', align: 'right', render: (_, d) => (<Button size="small" icon={<FileTextOutlined />} onClick={() => void insuranceAdminApi.openDocument(d.key).catch((e) => message.error(errText(e)))}>View</Button>) },
                  ]}
                />
              )}
            </Section>

            {open.kind === 'offline' && (
              <>
                <Facts title="Applicant" icon="👤" tone="green" data={open.applicant} />
                <Facts title="Vehicle" icon="🚗" tone="blue" data={open.vehicle} />
                <Facts title="Previous policy" icon="📄" tone="amber" data={open.policy} />
                <Facts title="Plan wanted" icon="🆕" tone="teal" data={open.plan as Record<string, unknown> | undefined} />
              </>
            )}
            <Section tone="slate" icon="🕘" title="Activity">
              <ItemTrail entityId={open.id} refreshKey={`${open.updatedAt}${open.assignedToId ?? ''}${open.status}`} />
              <Paragraph type="secondary" style={{ fontSize: 13.5, marginTop: 8 }}>Request ID {open.id}</Paragraph>
            </Section>
          </>
        )}
      </Drawer>
    </div>
  );
}
