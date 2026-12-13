import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Input, Modal, Table, Tag, Typography, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { listOrders, markRefunded, type ProductOrder } from '../api/products';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Online purchases from the Plans page. */
export default function ProductOrdersPage() {
  const [rows, setRows] = useState<ProductOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    listOrders().then((r) => { setRows(r); setError(''); }).catch((e) => setError(e instanceof Error ? e.message : 'Could not load the orders.')).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const [refunding, setRefunding] = useState<ProductOrder | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const saveRefund = async () => {
    if (!refunding) return;
    setSaving(true);
    try {
      await markRefunded(refunding.id, note.trim());
      message.success('Marked as refunded');
      setRefunding(null);
      load();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: 28 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>Product Orders</Typography.Title>
          <span>Purchases from the Plans page. "Pending" means no payment has been confirmed.</span>
        </div>
        <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>Refresh</Button>
      </div>
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Table<ProductOrder> rowKey="id" size="small" loading={loading} dataSource={rows} pagination={{ pageSize: 20 }} scroll={{ x: 900 }}
        columns={[
          { title: 'Date', dataIndex: 'createdAt', render: (d: string) => dayjs(d).format('DD MMM YYYY, hh:mm A') },
          { title: 'Plan', dataIndex: 'planName' },
          { title: 'Name', dataIndex: 'name' },
          { title: 'Mobile', dataIndex: 'mobile' },
          { title: 'Email', dataIndex: 'email' },
          { title: 'Amount', dataIndex: 'amount', align: 'right', render: inr },
          { title: 'Status', dataIndex: 'status', render: (s: string, r) => <><Tag color={s === 'Paid' ? 'green' : s === 'Refunded' ? 'red' : 'orange'}>{s}</Tag>{r.refundNote && <div style={{ fontSize: 13 }}>{r.refundNote}</div>}</> },
          { title: '', width: 130, render: (_, r) => r.status === 'Paid' && <Button size="small" onClick={() => { setNote(''); setRefunding(r); }}>Mark refunded</Button> },
        ]} />
      <Modal open={!!refunding} title={refunding ? `Refund of ${inr(refunding.amount)} to ${refunding.name}` : ''} onCancel={() => setRefunding(null)}
        okText="Mark refunded" okButtonProps={{ disabled: note.trim().length < 3, loading: saving }} onOk={saveRefund}>
        <p>This only records the refund. <strong>Send the money back from the PayU dashboard first</strong>, then note its reference here.</p>
        <p style={{ fontSize: 13 }}>Transaction: {refunding?.txnId}</p>
        <Input.TextArea rows={2} maxLength={220} value={note} onChange={(e) => setNote(e.target.value)} placeholder="PayU refund reference and reason" />
      </Modal>
    </div>
  );
}
