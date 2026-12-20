import { useEffect } from 'react';
import { Alert, Button, Checkbox, DatePicker, Form, Input, InputNumber, Select, Tag, Upload, message } from 'antd';
import { DeleteOutlined, SaveOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import type { Ticket } from '../types';
import { api } from '../api/mockApi';
import { GENERAL_INSURERS } from '../lib/insurers';
import { PAY_MODES, missingNewPolicy, needsProof, type NewPolicy } from '../lib/newPolicy';
import { COVERS } from './InsuranceCoverFields';
import { QUOTE_GST_PERCENT } from '../lib/quotes';
import PartnerSelect from './PartnerSelect';
import { FILE_KIND_LABEL, MAX_FILE_BYTES, openWorkItemFile, uploadWorkItemFile, type WorkItemFileKind } from '../api/workItemFiles';

const full = { width: '100%' };
const DATE = 'YYYY-MM-DD';
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0 18px' } as const;
const section = { border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 16px', marginBottom: 16, background: '#fafbfc' } as const;

type DateKeys = 'startDate' | 'expiryDate' | 'cashbackPaidOn' | 'referralPaidOn';
type FormValues = Omit<NewPolicy, DateKeys> & Partial<Record<DateKeys, Dayjs>>;

/** What the form starts with: what was saved, else what the work item already knows (chosen insurer, cover, quote premium, referral). */
function initialValues(t: Ticket): FormValues {
  const saved = t.newPolicy;
  const d = t.insuranceDetails;
  const pick = <K extends keyof NewPolicy>(k: K, fallback?: NewPolicy[K]) => (saved && saved[k] != null ? saved[k] : fallback);
  const day = (v?: string) => (v ? dayjs(v) : undefined);
  return {
    insurer: pick('insurer', t.payment?.insurer),
    policyNumber: pick('policyNumber'),
    coverType: pick('coverType', d?.newCoverType),
    startDate: day(saved?.startDate),
    expiryDate: day(saved?.expiryDate),
    idv: pick('idv', d?.newIdv ?? undefined),
    ncbPercent: pick('ncbPercent'),
    netPremium: pick('netPremium', t.policy?.netPremium || undefined),
    gst: pick('gst', t.policy?.gst || undefined),
    totalPremium: pick('totalPremium', t.policy?.totalPremium || undefined),
    internalNotes: pick('internalNotes'),
    hasCashback: pick('hasCashback', false),
    cashbackAmount: pick('cashbackAmount'),
    cashbackMode: pick('cashbackMode'),
    cashbackReference: pick('cashbackReference'),
    cashbackPaidOn: day(saved?.cashbackPaidOn),
    isReferral: pick('isReferral', !!t.referredById),
    referralPartnerId: pick('referralPartnerId', t.referredById ?? undefined),
    referralCommission: pick('referralCommission'),
    referralMode: pick('referralMode'),
    referralReference: pick('referralReference'),
    referralPaidOn: day(saved?.referralPaidOn),
  };
}

const refLabel = (mode?: string) => (mode === 'Online payment link' ? 'Payment link' : mode === 'Cheque' ? 'Cheque number' : 'UTR / transaction ID');

/** The files of one kind on this work item, with an upload button. They are saved at once, apart from the form. */
function DocBox({ ticket, kind, onChanged, hint }: { ticket: Ticket; kind: WorkItemFileKind; onChanged: () => void; hint?: string }) {
  const docs = ticket.documents.filter((d) => d.type === kind);
  const add = async (file: File) => {
    if (file.size > MAX_FILE_BYTES) { message.error(`${file.name} is larger than 10 MB`); return; }
    try { await uploadWorkItemFile(ticket.id, file, kind); message.success(`${FILE_KIND_LABEL[kind]} uploaded`); onChanged(); }
    catch (e) { message.error(e instanceof Error ? e.message : 'Upload failed'); }
  };
  const open = (d: Ticket['documents'][number]) => {
    if (d.fileUrl) { window.open(d.fileUrl, '_blank', 'noopener'); return; }
    openWorkItemFile(ticket.id, d.id).catch((e) => message.error((e as Error).message || 'Could not open the file'));
  };
  return (
    <div style={{ marginBottom: 12 }}>
      {docs.map((d) => (
        <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Tag color="green">Uploaded</Tag>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.fileName}</span>
          <Button size="small" onClick={() => open(d)}>View</Button>
          <Button size="small" danger icon={<DeleteOutlined />} onClick={async () => { await api.deleteDocument(ticket.id, d.id); onChanged(); }} />
        </div>
      ))}
      <Upload showUploadList={false} accept=".pdf,.jpg,.jpeg,.png" beforeUpload={(f) => { void add(f); return false; }}>
        <Button icon={<UploadOutlined />}>{docs.length ? 'Add another file' : `Upload ${FILE_KIND_LABEL[kind]}`}</Button>
      </Upload>
      <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>{hint ?? 'PDF, JPG or PNG, up to 10 MB'}</div>
    </div>
  );
}

/** One payment: amount, mode, and (for an online payment) the link or UTR and a screenshot. Used for the customer cashback and the referral commission. */
function PaymentBlock({ ticket, p, mode, kind, amountLabel, onChanged }: {
  ticket: Ticket; p: 'cashback' | 'referral'; mode?: string; kind: WorkItemFileKind; amountLabel: string; onChanged: () => void;
}) {
  const amount = p === 'cashback' ? 'cashbackAmount' : 'referralCommission';
  const req = [{ required: true, message: 'Required' }];
  return (
    <>
      <div style={grid}>
        <Form.Item name={amount} label={amountLabel} rules={req}><InputNumber style={full} min={p === 'cashback' ? 1 : 0} /></Form.Item>
        <Form.Item name={`${p}Mode`} label="Mode of payment" rules={req}><Select options={PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="Select mode" /></Form.Item>
        <Form.Item name={`${p}PaidOn`} label="Paid on" rules={req}><DatePicker style={full} format="DD/MM/YYYY" disabledDate={(d) => d.isAfter(dayjs(), 'day')} /></Form.Item>
        {mode && mode !== 'Cash' && (
          <Form.Item name={`${p}Reference`} label={refLabel(mode)} rules={needsProof(mode) ? req : []}>
            <Input maxLength={300} placeholder={mode === 'Online payment link' ? 'https://…' : undefined} />
          </Form.Item>
        )}
      </div>
      {needsProof(mode) && (
        <div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Payment screenshot <span style={{ color: '#dc2626' }}>*</span></div>
          <DocBox ticket={ticket} kind={kind} onChanged={onChanged} hint="Screenshot of the payment (JPG, PNG or PDF, up to 10 MB)" />
        </div>
      )}
    </>
  );
}

/** The issued policy and what was paid out on it: every part is entered here and saved together; the work item cannot be closed until all are filled. */
export default function NewPolicyDetails({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const [form] = Form.useForm<FormValues>();
  // A file upload refreshes the ticket; only a change to the saved details should reset what is typed.
  const savedKey = JSON.stringify(ticket.newPolicy ?? null) + (ticket.referredById ?? '');
  useEffect(() => { form.setFieldsValue(initialValues(ticket)); }, [ticket.id, savedKey, form]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = Form.useWatch('coverType', form);
  const hasCashback = Form.useWatch('hasCashback', form);
  const cashbackMode = Form.useWatch('cashbackMode', form);
  const isReferral = Form.useWatch('isReferral', form);
  const referralMode = Form.useWatch('referralMode', form);
  const req = [{ required: true, message: 'Required' }];
  const insurers = [...new Set([ticket.payment?.insurer, ...GENERAL_INSURERS].filter(Boolean) as string[])];
  const missing = missingNewPolicy(ticket.newPolicy, ticket.documents);

  // GST is worked out from the net premium (it can still be corrected by hand); the total is always net + GST.
  const total = (changed: Partial<FormValues>) => {
    if (changed.netPremium === undefined && changed.gst === undefined) return;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    if (changed.netPremium !== undefined) {
      const net = changed.netPremium;
      form.setFieldsValue(net == null ? { gst: undefined, totalPremium: undefined } : { gst: round2((net * QUOTE_GST_PERCENT) / 100), totalPremium: round2(net + round2((net * QUOTE_GST_PERCENT) / 100)) });
      return;
    }
    const { netPremium, gst } = form.getFieldsValue();
    if (netPremium != null && gst != null) form.setFieldValue('totalPremium', round2(netPremium + gst));
  };

  const save = async () => {
    const v = form.getFieldsValue();
    const fmt = (d?: Dayjs) => d?.format(DATE);
    const newPolicy = {
      ...v, startDate: fmt(v.startDate), expiryDate: fmt(v.expiryDate), cashbackPaidOn: fmt(v.cashbackPaidOn), referralPaidOn: fmt(v.referralPaidOn),
      hasCashback: !!v.hasCashback, isReferral: !!v.isReferral,
    } as NewPolicy;
    try {
      await api.updateTicket(ticket.id, { newPolicy } as Partial<Ticket>);
      message.success('New policy details saved');
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save the policy details');
    }
  };

  return (
    <Form form={form} layout="vertical" initialValues={initialValues(ticket)} onValuesChange={total} onFinish={() => void save()}>
      {missing.length > 0
        ? <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Fill in every field and save to be able to close this work item." description={`Still empty: ${missing.join(', ')}`} />
        : <Alert type="success" showIcon style={{ marginBottom: 16 }} message="All policy details are filled in." />}
      <div style={grid}>
        <Form.Item name="insurer" label="Insurer" rules={req}><Select showSearch options={insurers.map((i) => ({ value: i, label: i }))} placeholder="Select insurer" /></Form.Item>
        <Form.Item name="policyNumber" label="Policy Number" rules={req}><Input maxLength={80} /></Form.Item>
        <Form.Item name="coverType" label="Cover Type" rules={req}><Select options={COVERS} placeholder="Select cover" /></Form.Item>
        <Form.Item name="startDate" label="Policy Start Date" rules={req}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
        <Form.Item name="expiryDate" label="Policy Expiry Date" rules={req}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
        {cover !== 'Third Party' && <Form.Item name="idv" label="IDV (INR)" rules={req}><InputNumber style={full} min={0} /></Form.Item>}
        <Form.Item name="ncbPercent" label="NCB %" rules={req}><InputNumber style={full} min={0} max={100} /></Form.Item>
        <Form.Item name="netPremium" label="Net Premium (INR)" rules={req}><InputNumber style={full} min={0} /></Form.Item>
        <Form.Item name="gst" label={`GST ${QUOTE_GST_PERCENT}% (INR)`} rules={req}><InputNumber style={full} min={0} /></Form.Item>
        <Form.Item name="totalPremium" label="Total Premium (INR)" rules={req}><InputNumber style={full} min={0} /></Form.Item>
      </div>

      <div style={section}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Customer policy copy <span style={{ color: '#dc2626' }}>*</span></div>
        <DocBox ticket={ticket} kind="PolicyCopy" onChanged={onSaved} hint="The policy document issued for the customer (PDF, JPG or PNG, up to 10 MB)" />
      </div>

      <div style={section}>
        <Form.Item name="hasCashback" valuePropName="checked" style={{ marginBottom: hasCashback ? 12 : 0 }}>
          <Checkbox><b>Cashback given to the customer</b></Checkbox>
        </Form.Item>
        {hasCashback && <PaymentBlock ticket={ticket} p="cashback" mode={cashbackMode} kind="CashbackProof" amountLabel="Cashback amount (INR)" onChanged={onSaved} />}
      </div>

      <div style={section}>
        <Form.Item name="isReferral" valuePropName="checked" style={{ marginBottom: isReferral ? 12 : 0 }}>
          <Checkbox><b>Referral (came through an Askus Partner)</b></Checkbox>
        </Form.Item>
        {isReferral && (
          <>
            <Form.Item name="referralPartnerId" label="Askus Partner" rules={[{ required: true, message: 'Select the partner' }]}
              extra={ticket.referredById ? 'Taken from this work item.' : 'Only partners already registered in the portal are listed.'}>
              <PartnerSelect disabled={!!ticket.referredById} />
            </Form.Item>
            <PaymentBlock ticket={ticket} p="referral" mode={referralMode} kind="CommissionProof" amountLabel="Referral commission (INR)" onChanged={onSaved} />
          </>
        )}
      </div>

      <Form.Item name="internalNotes" label="Internal Notes" rules={[{ required: true, whitespace: true, message: 'Required' }]}>
        <Input.TextArea rows={3} maxLength={1000} showCount placeholder="Notes for the team about this policy (not shown to the customer)" />
      </Form.Item>
      <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>Save changes</Button>
    </Form>
  );
}
