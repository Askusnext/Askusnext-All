import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Card, DatePicker, Empty, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Table, Tag, Typography, Upload, message,
} from 'antd';
import { DeleteOutlined, PaperClipOutlined, PlusOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { UploadFile } from 'antd/es/upload/interface';
import dayjs, { type Dayjs } from 'dayjs';
import {
  PETTY_CASH_CATEGORIES, RECEIPT_ACCEPT, checkReceipt, inr, pettyCashApi,
  type PettyCashEntry, type PettyCashInput, type PettyCashSummary, type PettyCashType,
} from '../api/pettyCash';
import { openLocalFile } from '../lib/fileTypes';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const when = (iso: string) => dayjs(iso).format('DD MMM YYYY');

function SummaryCards({ summary }: { summary: PettyCashSummary }) {
  const cards: { label: string; value: number; color: string }[] = [
    { label: 'Received', value: summary.totalIn, color: '#16a34a' },
    { label: 'Spent', value: summary.totalOut, color: '#dc2626' },
    { label: 'Balance in hand', value: summary.balance, color: summary.balance < 0 ? '#dc2626' : '#1d4ed8' },
  ];
  return (
    <Space size={16} wrap style={{ marginBottom: 16 }}>
      {cards.map((c) => (
        <Card key={c.label} size="small" style={{ minWidth: 180 }}>
          <Text type="secondary" style={{ fontSize: 14 }}>{c.label}</Text>
          <div style={{ fontSize: 20, fontWeight: 700, color: c.color }}>{inr(c.value)}</div>
        </Card>
      ))}
    </Space>
  );
}

function EntryModal({ open, entry, onClose, onSaved }: { open: boolean; entry: PettyCashEntry | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<PettyCashInput>();
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const byLabel = Form.useWatch('type', form) === 'IN' ? 'Received by' : 'Spent by';

  useEffect(() => {
    if (open) pettyCashApi.staff().then(setStaff).catch((e) => message.error(errText(e)));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setRemoveReceipt(false);
    form.setFieldsValue(
      entry
        ? { entryDate: dayjs(entry.entryDate) as unknown as never, type: entry.type, amount: entry.amount, category: entry.category, employeeId: entry.employeeId ?? undefined, party: entry.party ?? undefined, remarks: entry.remarks ?? undefined }
        : { entryDate: dayjs() as unknown as never, type: 'OUT' },
    );
  }, [open, entry, form]);

  const submit = async () => {
    const v = await form.validateFields();
    const input: PettyCashInput = { ...v, entryDate: dayjs(v.entryDate as unknown as Dayjs).format('YYYY-MM-DD') };
    setSaving(true);
    try {
      if (entry) await pettyCashApi.update(entry.id, input, file, removeReceipt);
      else await pettyCashApi.create(input, file);
      message.success(entry ? 'Entry updated' : 'Entry added');
      onSaved();
    } catch (e) {
      message.error(errText(e));
    } finally {
      setSaving(false);
    }
  };

  const uploadFile: UploadFile[] = file ? [{ uid: '-1', name: file.name, status: 'done' }] : [];

  return (
    <Modal open={open} title={entry ? 'Edit entry' : 'Add petty cash entry'} onCancel={onClose} destroyOnClose
      footer={<Space><Button onClick={onClose}>Cancel</Button><Button type="primary" loading={saving} onClick={submit}>{entry ? 'Save' : 'Add'}</Button></Space>}>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Space style={{ width: '100%' }} size="middle" align="start">
          <Form.Item name="entryDate" label="Date" rules={[{ required: true, message: 'Required' }]}><DatePicker format="DD/MM/YYYY" disabledDate={(d) => d.isAfter(dayjs(), 'day')} /></Form.Item>
          <Form.Item name="type" label="Type" rules={[{ required: true }]}>
            <Radio.Group options={[{ value: 'IN', label: 'Received' }, { value: 'OUT', label: 'Spent' }]} optionType="button" buttonStyle="solid" />
          </Form.Item>
        </Space>
        <Form.Item name="amount" label="Amount (₹)" rules={[{ required: true, message: 'Required' }, { type: 'number', min: 0.01, message: 'Amount must be greater than 0' }]}>
          <InputNumber style={{ width: '100%' }} min={0.01} step={10} placeholder="500" />
        </Form.Item>
        <Form.Item name="category" label="Category / Purpose" rules={[{ required: true, message: 'Required' }]}>
          <Select showSearch placeholder="Select or type a category" options={PETTY_CASH_CATEGORIES.map((c) => ({ value: c, label: c }))}
            onSearch={(v) => v && !PETTY_CASH_CATEGORIES.includes(v) && form.setFieldValue('category', v)} />
        </Form.Item>
        <Form.Item name="employeeId" label={`${byLabel} (employee)`} rules={[{ required: true, message: 'Select the employee' }]}>
          <Select showSearch optionFilterProp="label" placeholder="Select employee"
            options={[
              ...staff.map((s) => ({ value: s.id, label: s.name })),
              // Someone who has since left still shows by name on their old entry.
              ...(entry?.employeeId && !staff.some((s) => s.id === entry.employeeId) ? [{ value: entry.employeeId, label: entry.employeeName ?? 'Former staff' }] : []),
            ]} />
        </Form.Item>
        <Form.Item name="party" label="Paid to / Received from"><Input maxLength={120} placeholder="Name of vendor or person" /></Form.Item>
        <Form.Item name="remarks" label="Remarks"><Input.TextArea rows={2} maxLength={2000} /></Form.Item>
        <Form.Item label="Receipt (PDF, JPG, PNG, Excel — optional)">
          <Upload
            accept={RECEIPT_ACCEPT} maxCount={1} fileList={uploadFile} showUploadList={{ showRemoveIcon: true }}
            beforeUpload={(f) => {
              const err = checkReceipt(f);
              if (err) { message.error(err); return Upload.LIST_IGNORE; }
              setFile(f);
              setRemoveReceipt(false);
              return false;
            }}
            onRemove={() => { setFile(null); if (entry?.hasReceipt) setRemoveReceipt(true); }}
          >
            {!file && <Button icon={<UploadOutlined />}>Attach receipt</Button>}
          </Upload>
          {entry?.hasReceipt && !file && !removeReceipt && <Text type="secondary" style={{ fontSize: 14 }}>Current receipt: {entry.receiptFileName}. Remove it above to replace.</Text>}
        </Form.Item>
      </Form>
    </Modal>
  );
}

export default function PettyCashPage() {
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);
  const [type, setType] = useState<PettyCashType | undefined>();
  const [entries, setEntries] = useState<PettyCashEntry[]>([]);
  const [summary, setSummary] = useState<PettyCashSummary>({ totalIn: 0, totalOut: 0, balance: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modalEntry, setModalEntry] = useState<PettyCashEntry | null | undefined>(undefined);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await pettyCashApi.list({ from: range?.[0].format('YYYY-MM-DD'), to: range?.[1].format('YYYY-MM-DD'), type });
      setEntries(res.entries);
      setSummary(res.summary);
      setError('');
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [range, type]);

  useEffect(() => { void load(); }, [load]);

  const remove = async (id: string) => {
    try {
      await pettyCashApi.remove(id);
      message.success('Entry deleted');
      void load();
    } catch (e) {
      message.error(errText(e));
    }
  };

  const openReceipt = async (id: string, fileName: string) => {
    try {
      const url = await pettyCashApi.receiptUrl(id);
      openLocalFile(url, fileName);
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      message.error(errText(e));
    }
  };

  const columns: ColumnsType<PettyCashEntry> = useMemo(() => [
    { title: 'Date', dataIndex: 'entryDate', width: 110, render: when },
    { title: 'Type', dataIndex: 'type', width: 90, render: (t: PettyCashType) => <Tag color={t === 'IN' ? 'green' : 'red'}>{t === 'IN' ? 'Received' : 'Spent'}</Tag> },
    { title: 'Category', dataIndex: 'category', width: 140 },
    { title: 'Spent / Received by', dataIndex: 'employeeName', width: 160, render: (n: string | null) => n || '—' },
    { title: 'Paid to / Received from', dataIndex: 'party', render: (p: string | null) => p || '—' },
    { title: 'Remarks', dataIndex: 'remarks', render: (r: string | null) => r || '—', ellipsis: true },
    { title: 'Amount', dataIndex: 'amount', width: 120, align: 'right', render: (a: number, r) => <span style={{ color: r.type === 'IN' ? '#16a34a' : '#dc2626' }}>{r.type === 'IN' ? '+' : '-'}{inr(a)}</span> },
    { title: 'Balance', dataIndex: 'runningBalance', width: 130, align: 'right', render: inr },
    {
      title: 'Receipt', width: 80, align: 'center',
      render: (_, r) => (r.hasReceipt ? <Button type="text" icon={<PaperClipOutlined />} onClick={() => void openReceipt(r.id, r.receiptFileName ?? 'receipt')} /> : '—'),
    },
    {
      title: '', width: 110, align: 'right',
      render: (_, r) => (
        <Space>
          {r.canEdit && <Button size="small" onClick={() => setModalEntry(r)}>Edit</Button>}
          {r.canDelete && (
            <Popconfirm title="Delete this entry?" onConfirm={() => void remove(r.id)}>
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ], []);

  return (
    <div style={{ padding: 28 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>Petty Cash</Title>
          <Text type="secondary">Office cash received and spent, with a running balance.</Text>
        </div>
        <Space wrap>
          <RangePicker value={range} onChange={(r) => setRange(r && r[0] && r[1] ? [r[0] as unknown as Dayjs, r[1] as unknown as Dayjs] : null)} allowClear disabledDate={(d) => d.isAfter(dayjs(), 'day')} />
          <Select allowClear placeholder="All types" value={type} onChange={setType} style={{ width: 140 }} options={[{ value: 'IN', label: 'Received' }, { value: 'OUT', label: 'Spent' }]} />
          <Button icon={<ReloadOutlined />} onClick={() => void load()} loading={loading}>Refresh</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalEntry(null)}>Add entry</Button>
        </Space>
      </div>

      {error && <Alert type="error" showIcon style={{ marginBottom: 16 }} message="Could not load petty cash" description={error} />}

      <SummaryCards summary={summary} />

      <Table<PettyCashEntry>
        rowKey="id" size="small" loading={loading} columns={columns} dataSource={entries} pagination={{ pageSize: 20 }}
        locale={{ emptyText: <Empty description="No entries yet" /> }} scroll={{ x: 1160 }}
      />

      <EntryModal
        open={modalEntry !== undefined}
        entry={modalEntry ?? null}
        onClose={() => setModalEntry(undefined)}
        onSaved={() => { setModalEntry(undefined); void load(); }}
      />
    </div>
  );
}
