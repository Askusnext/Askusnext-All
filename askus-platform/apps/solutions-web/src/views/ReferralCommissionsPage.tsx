import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card, Segmented, Select, Table, Tag } from 'antd';
import dayjs from 'dayjs';
import PeriodPicker from '../components/PeriodPicker';
import { periodText, type Period } from '../lib/period';
import { apiClient } from '../api/api';
import { useAppSelector } from '../store';
import type { ReferralItem, ReferralPartner, ReferralReport } from '../types';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const date = (v: string) => dayjs(v).format('DD/MM/YYYY');
type Show = 'All' | 'Pending' | 'Paid';

/** Each partner's work items; staff open one to enter or pay its commission. */
function Items({ items }: { items: ReferralItem[] }) {
  return (
    <Table size="small" pagination={false} rowKey="ticketId" dataSource={items} scroll={{ x: true }} columns={[
      { title: 'Work item', render: (_, r) => <Link to={`/tickets/${r.ticketId}`}>{r.ticketNumber}</Link> },
      { title: 'Created', dataIndex: 'createdAt', render: date },
      { title: 'Customer', dataIndex: 'customerName' },
      { title: 'Vehicle', dataIndex: 'vehicleRegNo', render: (v: string | null) => v || '—' },
      { title: 'Work item status', dataIndex: 'status' },
      { title: 'Commission', render: (_, r) => (r.amount == null ? <span style={{ color: '#475569' }}>Not entered yet</span> : <><b>{rupees(r.amount)}</b>{r.estimated && <span style={{ color: '#475569' }}> (from slab, not saved yet)</span>}</>) },
      { title: 'Payment', render: (_, r) => <Tag color={r.paid ? 'success' : 'warning'}>{r.paid ? 'Paid' : 'Pending'}</Tag> },
      { title: 'Paid on', dataIndex: 'paidOn', render: (v: string | null) => (v ? date(v) : '—') },
      { title: 'Mode / reference', render: (_, r) => [r.mode, r.reference !== r.mode && r.reference].filter(Boolean).join(' · ') || '—' },
    ]} />
  );
}

/** What each Askus Partner has earned for referrals: paid and still to pay. A partner sees only their own. */
export default function ReferralCommissionsPage() {
  const partnerView = useAppSelector((s) => s.auth.user?.role) === 'Agent';
  const [key, setKey] = useState<Period | undefined>();
  const [partner, setPartner] = useState<string>();
  const [show, setShow] = useState<Show>('All');
  const [report, setReport] = useState<ReferralReport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setReport(null);
    setError('');
    apiClient.getReferralCommissions(key)
      .then((r) => { if (current) setReport(r); })
      .catch((e) => { if (current) setError(e instanceof Error ? e.message : 'Could not load the referral commissions.'); });
    return () => { current = false; };
  }, [key]);

  const id = (p: { id: string | null; name: string }) => p.id ?? p.name;
  const people = (report?.partners ?? []).filter((p) => !partner || id(p) === partner)
    .map((p) => ({ ...p, items: p.items.filter((i) => show === 'All' || i.paid === (show === 'Paid')) })).filter((p) => p.items.length);
  const sum = (k: 'paid' | 'pending') => people.reduce((n, p) => n + p[k], 0);
  const paidTitle = key ? `Paid, ${periodText(key)}` : 'Paid';

  return (
    <Card title="Referral commission" style={{ borderRadius: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <PeriodPicker value={key} onChange={setKey} allLabel="Paid at any time" />
        {!partnerView && (
          <Select aria-label="Askus Partner" allowClear showSearch optionFilterProp="label" placeholder="All partners" style={{ minWidth: 200 }} value={partner} onChange={setPartner}
            options={(report?.partners ?? []).map((p) => ({ value: id(p), label: p.name }))} />
        )}
        <Segmented<Show> options={['All', 'Pending', 'Paid']} value={show} onChange={setShow} />
      </div>
      {error ? <Alert type="error" message={error} /> : (
        <>
          <div style={{ marginBottom: 12, fontSize: 15 }}>
            {show !== 'Pending' && <>{paidTitle} <b style={{ color: '#059669' }}>{rupees(sum('paid'))}</b></>}
            {show === 'All' && ' · '}
            {show !== 'Paid' && <>Still to pay (as of today) <b style={{ color: '#b45309' }}>{rupees(sum('pending'))}</b></>}
          </div>
          {partnerView && report ? <Items items={people.flatMap((p) => p.items)} /> : (
            <Table<ReferralPartner> loading={!report} pagination={false} rowKey={id} dataSource={people} scroll={{ x: true }} locale={{ emptyText: 'No referral commissions here' }}
              expandable={{ expandedRowRender: (p) => <Items items={p.items} />, expandRowByClick: true }}
              columns={[
                { title: 'Askus Partner', dataIndex: 'name' },
                { title: 'Total', dataIndex: 'total', render: rupees, sorter: (a, b) => a.total - b.total },
                { title: paidTitle, dataIndex: 'paid', render: rupees, sorter: (a, b) => a.paid - b.paid },
                { title: 'Pending', dataIndex: 'pending', render: (v: number) => <b style={{ color: v ? '#b45309' : undefined }}>{rupees(v)}</b>, sorter: (a, b) => a.pending - b.pending },
                { title: 'Work items', render: (_, p) => p.items.length },
              ]} />
          )}
        </>
      )}
    </Card>
  );
}
