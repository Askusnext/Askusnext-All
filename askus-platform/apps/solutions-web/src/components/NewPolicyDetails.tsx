import { useEffect, type ReactNode } from 'react';
import { Alert, Button, Checkbox, DatePicker, Form, Input, InputNumber, Select, message } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import type { Ticket } from '../types';
import { api } from '../api/mockApi';
import { GENERAL_INSURERS } from '../lib/insurers';
import { CUSTOMER_PAY_MODES, PAY_MODES, missingNewPolicy, needsProof, type NewPolicy } from '../lib/newPolicy';
import { COVERS } from './InsuranceCoverFields';
import { QUOTE_GST_PERCENT } from '../lib/quotes';
import PartnerSelect from './PartnerSelect';
import type { WorkItemFileKind } from '../api/workItemFiles';
import DocBox from './DocBox';

const full = { width: '100%' };
const DATE = 'YYYY-MM-DD';
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0 14px' } as const;
const section = { border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px 2px', marginBottom: 10, background: '#fafbfc' } as const;
const item = { marginBottom: 10 } as const;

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
    customerPayMode: pick('customerPayMode', t.payment?.paymentMode),
    customerPayReference: pick('customerPayReference', t.payment?.transactionId),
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

/** One payment: amount, mode, and (for an online payment) the link or UTR and a screenshot. Used for the customer cashback and the referral commission. */
function PaymentBlock({ ticket, p, mode, kind, amountLabel, onChanged, lead }: {
  ticket: Ticket; p: 'cashback' | 'referral'; mode?: string; kind: WorkItemFileKind; amountLabel: string; onChanged: () => void; lead?: ReactNode;
}) {
  const amount = p === 'cashback' ? 'cashbackAmount' : 'referralCommission';
  const req = [{ required: true, message: 'Required' }];
  return (
    <div style={grid}>
      {lead}
      <Form.Item name={amount} label={amountLabel} rules={req} style={item}><InputNumber style={full} min={p === 'cashback' ? 1 : 0} /></Form.Item>
      <Form.Item name={`${p}Mode`} label="Mode of payment" rules={req} style={item}><Select options={PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="Select mode" /></Form.Item>
      <Form.Item name={`${p}PaidOn`} label="Paid on" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" disabledDate={(d) => d.isAfter(dayjs(), 'day')} /></Form.Item>
      {mode && mode !== 'Cash' && (
        <Form.Item name={`${p}Reference`} label={refLabel(mode)} rules={needsProof(mode) ? req : []} style={item}>
          <Input maxLength={300} placeholder={mode === 'Online payment link' ? 'https://…' : undefined} />
        </Form.Item>
      )}
      {needsProof(mode) && (
        <Form.Item label="Payment screenshot" required style={item}>
          <DocBox ticket={ticket} kind={kind} onChanged={onChanged} short hint="" />
        </Form.Item>
      )}
    </div>
  );
}

/** The issued policy and what was paid out on it: every part is entered here and saved together; the work item cannot be closed until all are filled. */
export default function NewPolicyDetails({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const [form] = Form.useForm<FormValues>();
  // A file upload refreshes the ticket; only a change to the saved details should reset what is typed.
  const savedKey = JSON.stringify(ticket.newPolicy ?? null) + (ticket.referredById ?? '');
  useEffect(() => { form.setFieldsValue(initialValues(ticket)); }, [ticket.id, savedKey, form]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = Form.useWatch('coverType', form);
  const customerPayMode = Form.useWatch('customerPayMode', form);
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
        ? <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Fill in every field and save to be able to close this work item." description={`Still empty: ${missing.join(', ')}`} />
        : <Alert type="success" showIcon style={{ marginBottom: 12 }} message="All policy details are filled in." />}
      <div style={grid}>
        <Form.Item name="insurer" label="Insurer" rules={req} style={item}><Select showSearch options={insurers.map((i) => ({ value: i, label: i }))} placeholder="Select insurer" /></Form.Item>
        <Form.Item name="policyNumber" label="Policy Number" rules={req} style={item}><Input maxLength={80} /></Form.Item>
        <Form.Item name="coverType" label="Cover Type" rules={req} style={item}><Select options={COVERS} placeholder="Select cover" /></Form.Item>
        <Form.Item name="startDate" label="Policy Start Date" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
        <Form.Item name="expiryDate" label="Policy Expiry Date" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
        {cover !== 'Third Party' && <Form.Item name="idv" label="IDV (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>}
        <Form.Item name="ncbPercent" label="NCB %" rules={req} style={item}><InputNumber style={full} min={0} max={100} /></Form.Item>
        <Form.Item name="netPremium" label="Net Premium (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>
        <Form.Item name="gst" label={`GST ${QUOTE_GST_PERCENT}% (INR)`} rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>
        <Form.Item name="totalPremium" label="Total Premium (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>
      </div>

      <div style={section}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Customer policy copy and payment</div>
        <div style={grid}>
          <Form.Item label="Customer policy copy" required style={item}>
            <DocBox ticket={ticket} kind="PolicyCopy" onChanged={onSaved} short hint="" />
          </Form.Item>
          <Form.Item name="customerPayMode" label="Customer payment method" rules={req} style={item}>
            <Select options={CUSTOMER_PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="How did the customer pay?" />
          </Form.Item>
          {customerPayMode && customerPayMode !== 'Cash' && (
            <Form.Item name="customerPayReference" label={customerPayMode === 'Online payment link' ? 'Payment link' : customerPayMode === 'Cheque' ? 'Cheque number' : 'Transaction ID'}
              rules={needsProof(customerPayMode) ? req : []} style={item}>
              <Input maxLength={300} placeholder={customerPayMode === 'Online payment link' ? 'https://…' : undefined} />
            </Form.Item>
          )}
          {needsProof(customerPayMode) && (
            <Form.Item label="Payment screenshot" required style={item}>
              <DocBox ticket={ticket} kind="PaymentProof" onChanged={onSaved} short hint="" />
            </Form.Item>
          )}
        </div>
      </div>

      <div style={section}>
        <Form.Item name="hasCashback" valuePropName="checked" style={{ marginBottom: hasCashback ? 8 : 10 }}>
          <Checkbox><b>Cashback given to the customer</b></Checkbox>
        </Form.Item>
        {hasCashback && <PaymentBlock ticket={ticket} p="cashback" mode={cashbackMode} kind="CashbackProof" amountLabel="Cashback amount (INR)" onChanged={onSaved} />}
      </div>

      <div style={section}>
        <Form.Item name="isReferral" valuePropName="checked" style={{ marginBottom: isReferral ? 8 : 10 }}>
          <Checkbox><b>Referral (came through an Askus Partner)</b></Checkbox>
        </Form.Item>
        {isReferral && (
          <PaymentBlock ticket={ticket} p="referral" mode={referralMode} kind="CommissionProof" amountLabel="Referral commission (INR)" onChanged={onSaved}
            lead={(
              <Form.Item name="referralPartnerId" label="Askus Partner" rules={[{ required: true, message: 'Select the partner' }]} style={item}
                tooltip={ticket.referredById ? 'Taken from this work item.' : 'Only partners already registered in the portal are listed.'}>
                <PartnerSelect disabled={!!ticket.referredById} />
              </Form.Item>
            )} />
        )}
      </div>

      <Form.Item name="internalNotes" label="Internal Notes" rules={[{ required: true, whitespace: true, message: 'Required' }]} style={item}>
        <Input.TextArea rows={2} maxLength={1000} showCount placeholder="Notes for the team about this policy (not shown to the customer)" />
      </Form.Item>
      <Button type="primary" htmlType="submit" icon={<SaveOutlined />}>Save changes</Button>
    </Form>
  );
}
