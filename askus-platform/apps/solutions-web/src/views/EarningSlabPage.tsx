import { useEffect, useState } from 'react';
import { Alert, Button, Card, Skeleton, Table, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { apiClient } from '../api/api';
import { STAFF_KEYS, authFileUrl } from '../api/session';
import type { PartnerEarnings } from '../types';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const heading = { margin: '24px 0 10px', fontSize: 17 };

async function downloadPdf() {
  const url = await authFileUrl(STAFF_KEYS, '/partner-earnings.pdf');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'askus-partner-earning-slab.pdf';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The referral bonus an Askus Partner can earn, by vehicle, with a PDF to share. */
export default function EarningSlabPage() {
  const [slab, setSlab] = useState<PartnerEarnings | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiClient.getPartnerEarnings().then(setSlab).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the earning slab.'));
  }, []);
  const download = async () => {
    setBusy(true);
    try { await downloadPdf(); } catch (e) { message.error(e instanceof Error ? e.message : 'Could not make the PDF'); } finally { setBusy(false); }
  };
  if (error) return <Alert type="error" message={error} />;
  if (!slab) return <Card><Skeleton active /></Card>;
  return (
    <Card title={slab.title} style={{ borderRadius: 12 }} extra={<Button type="primary" icon={<DownloadOutlined />} loading={busy} onClick={() => void download()}>Download PDF</Button>}>
      <p style={{ marginTop: 0, fontSize: 15 }}>{slab.intro}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
        {slab.vehicles.map((v) => (
          <div key={v.name} style={{ padding: 18, borderRadius: 14, textAlign: 'center', color: '#fff', background: 'linear-gradient(135deg, #1a2b63, #101b42)' }}>
            <div style={{ fontSize: 17, fontWeight: 700 }}>{v.name}</div>
            <div style={{ fontSize: 13 }}>{v.detail}</div>
            <div style={{ marginTop: 10, fontSize: 13 }}>Up to</div>
            <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.2, color: '#ffd166' }}>{rupees(v.upTo)}</div>
            <div style={{ fontSize: 13 }}>bonus per policy</div>
          </div>
        ))}
      </div>
      <h3 style={heading}>What you could earn in a month</h3>
      <Table<{ n: number }> size="small" pagination={false} rowKey="n" dataSource={slab.examples.map((n) => ({ n }))} scroll={{ x: true }} columns={[
        { title: 'Policies in the month', render: (_, { n }) => `${n} policies` },
        ...slab.vehicles.map((v) => ({ title: v.name, align: 'right' as const, render: (_: unknown, { n }: { n: number }) => <b style={{ color: '#166534' }}>Up to {rupees(n * v.upTo)}</b> })),
      ]} />
      <h3 style={heading}>How it works</h3>
      <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9 }}>{slab.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <h3 style={heading}>Please note</h3>
      <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>{slab.notes.map((s) => <li key={s}>{s}</li>)}</ul>
    </Card>
  );
}
