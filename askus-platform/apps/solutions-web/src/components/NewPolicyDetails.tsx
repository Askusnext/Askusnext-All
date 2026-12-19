import { useEffect } from 'react';
import { Alert, Button, DatePicker, Form, Input, InputNumber, Select, message } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import type { Ticket } from '../types';
import { api } from '../api/mockApi';
import { GENERAL_INSURERS } from '../lib/insurers';
import { missingNewPolicy, type NewPolicy } from '../lib/newPolicy';
import { COVERS } from './InsuranceCoverFields';
import { QUOTE_GST_PERCENT } from '../lib/quotes';

const full = { width: '100%' };
const DATE = 'YYYY-MM-DD';

type FormValues = Omit<NewPolicy, 'startDate' | 'expiryDate'> & { startDate?: Dayjs; expiryDate?: Dayjs };

/** What the form starts with: what was saved, else what the work item already knows (chosen insurer, cover, quote premium). */
function initialValues(t: Ticket): FormValues {
  const saved = t.newPolicy;
  const d = t.insuranceDetails;
  const pick = <K extends keyof NewPolicy>(k: K, fallback?: NewPolicy[K]) => (saved && saved[k] != null ? saved[k] : fallback);
  return {
    insurer: pick('insurer', t.payment?.insurer),
    policyNumber: pick('policyNumber'),
    coverType: pick('coverType', d?.newCoverType),
    startDate: saved?.startDate ? dayjs(saved.startDate) : undefined,
    expiryDate: saved?.expiryDate ? dayjs(saved.expiryDate) : undefined,
    idv: pick('idv', d?.newIdv ?? undefined),
    ncbPercent: pick('ncbPercent'),
    netPremium: pick('netPremium', t.policy?.netPremium || undefined),
    gst: pick('gst', t.policy?.gst || undefined),
    totalPremium: pick('totalPremium', t.policy?.totalPremium || undefined),
    internalNotes: pick('internalNotes'),
  };
}

/** The issued policy: every field is entered here and saved together; the work item cannot be closed until all are filled. */
export default function NewPolicyDetails({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const [form] = Form.useForm<FormValues>();
  useEffect(() => { form.setFieldsValue(initialValues(ticket)); }, [ticket, form]);
  const cover = Form.useWatch('coverType', form);
  const req = [{ required: true, message: 'Required' }];
  const insurers = [...new Set([ticket.payment?.insurer, ...GENERAL_INSURERS].filter(Boolean) as string[])];
  const missing = missingNewPolicy(ticket.newPolicy);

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
    const newPolicy: NewPolicy = {
      ...v, startDate: v.startDate?.format(DATE), expiryDate: v.expiryDate?.format(DATE),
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
      <Alert type={ticket.referredByName ? 'info' : 'success'} showIcon style={{ marginBottom: 16 }}
        message={ticket.referredByName ? <>Referral partner: <strong>{ticket.referredByName}</strong></> : <>Direct customer: no referral partner</>}
        description={ticket.referredByName
          ? 'This partner is selected automatically for the commission share when the work item is closed.'
          : 'Any cashback to the customer is entered when the work item is closed.'} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0 18px' }}>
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
      <Form.Item name="internalNotes" label="Internal Notes" rules={[{ required: true, whitespace: true, message: 'Required' }]}>
        <Input.TextArea rows={3} maxLength={1000} showCount placeholder="Notes for the team about this policy (not shown to the customer)" />
      </Form.Item>
      <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>Save changes</Button>
    </Form>
  );
}
