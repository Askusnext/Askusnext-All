import { useEffect, type ReactNode } from 'react';
import { Button, Checkbox, DatePicker, Form, Input, InputNumber, Select, Tag, message } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import type { Ticket } from '../types';
import { api } from '../api/mockApi';
import { GENERAL_INSURERS } from '../lib/insurers';
import { CUSTOMER_PAY_MODES, PAY_MODES, missingNewPolicy, needsProof, withReferral, type NewPolicy } from '../lib/newPolicy';
import { COVERS } from './InsuranceCoverFields';
import { QUOTE_GST_PERCENT } from '../lib/quotes';
import PartnerSelect from './PartnerSelect';
import type { WorkItemFileKind } from '../api/workItemFiles';
import DocBox from './DocBox';
import PaymentCollected from './PaymentCollected';

const full = { width: '100%' };
const DATE = 'YYYY-MM-DD';
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0 14px' } as const;
const item = { marginBottom: 10 } as const;
/** One section: a quiet white card with a small tinted icon, a title, an optional control on the right, then the fields. */
function Card({ tone, icon, title, extra, children }: { tone: string; icon: string; title: string; extra?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`td-card tone-${tone}`}>
      <div className="td-card-head">
        <span className="workspace-module-icon">{icon}</span>
        <span style={{ flex: 1 }}>{title}</span>
        {extra}
      </div>
      {children}
    </div>
  );
}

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
    totalCommission: pick('totalCommission'),
    checklistCompleted: pick('checklistCompleted', false),
    internalNotes: pick('internalNotes'),
    customerPayMode: pick('customerPayMode', t.payment?.paymentMode),
    hasCashback: pick('hasCashback', false),
    cashbackAmount: pick('cashbackAmount'),
    cashbackMode: pick('cashbackMode'),
    cashbackReference: pick('cashbackReference'),
    cashbackPaidOn: day(saved?.cashbackPaidOn),
    // The work item's own referral wins, so one chosen after these details were saved is not missed.
    isReferral: !!t.referredById || !!saved?.isReferral,
    referralPartnerId: t.referredById ?? saved?.referralPartnerId,
    referralCommission: pick('referralCommission'),
    referralMode: pick('referralMode'),
    referralReference: pick('referralReference'),
    referralPaidOn: day(saved?.referralPaidOn),
  };
}

/** The form's values the way they are stored. */
const toNewPolicy = (v: FormValues): NewPolicy => {
  const fmt = (d?: Dayjs) => d?.format(DATE);
  return {
    ...v, startDate: fmt(v.startDate), expiryDate: fmt(v.expiryDate), cashbackPaidOn: fmt(v.cashbackPaidOn), referralPaidOn: fmt(v.referralPaidOn),
    hasCashback: !!v.hasCashback, isReferral: !!v.isReferral,
  };
};

const refLabel = (mode?: string) => (mode === 'Online payment link' ? 'Payment link' : mode === 'Cheque' ? 'Cheque number' : 'UTR / transaction ID');

/** One payment: amount, mode, and (for an online payment) the link or UTR and a screenshot. Used for the customer cashback and the referral commission. */
function PaymentBlock({ ticket, p, mode, kind, amountLabel, onChanged, lead }: {
  ticket: Ticket; p: 'cashback' | 'referral'; mode?: string; kind: WorkItemFileKind; amountLabel: string; onChanged: () => void; lead?: ReactNode;
}) {
  const amount = p === 'cashback' ? 'cashbackAmount' : 'referralCommission';
  const req = [{ required: true, message: 'Required' }];
  const amountRule = [{ required: true, message: p === 'cashback' ? 'Enter the cashback amount' : 'Enter the referral commission' }, { type: 'number' as const, min: 1, message: 'Must be more than 0' }];
  return (
    <div style={grid}>
      {lead}
      <Form.Item name={amount} label={amountLabel} rules={amountRule} style={item}><InputNumber style={full} min={0} /></Form.Item>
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
  const hasCashback = Form.useWatch('hasCashback', form);
  const cashbackMode = Form.useWatch('cashbackMode', form);
  const isReferral = Form.useWatch('isReferral', form);
  const referralMode = Form.useWatch('referralMode', form);
  // Everything typed so far, so the checklist and payment boxes below react at once instead of after Save changes.
  const typed = Form.useWatch([], form) as FormValues | undefined;
  const req = [{ required: true, message: 'Required' }];
  const insurers = [...new Set([ticket.payment?.insurer, ...GENERAL_INSURERS].filter(Boolean) as string[])];
  const missing = missingNewPolicy(withReferral(ticket.newPolicy, ticket.referredById), ticket.documents);
  const unfilled = (v: FormValues) => missingNewPolicy(withReferral(toNewPolicy(v), ticket.referredById), ticket.documents);
  const toFill = typed ? unfilled(typed) : missing;
  const complete = !!typed?.checklistCompleted && !toFill.length;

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

  const store = () => {
    const v = form.getFieldsValue();
    // A tick does not outlive a field that has been emptied since.
    return api.updateTicket(ticket.id, { newPolicy: { ...toNewPolicy(v), checklistCompleted: !!v.checklistCompleted && !unfilled(v).length } } as Partial<Ticket>);
  };
  const save = async (done = 'New policy details saved') => {
    try {
      await store();
      message.success(done);
      onSaved();
      return true;
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save the policy details');
      return false;
    }
  };
  /** Ticking saves everything on the tab with it; if that fails, the box goes back to how it was. */
  const tickChecklist = async (on: boolean) => {
    form.setFieldValue('checklistCompleted', on);
    if (!await save(on ? 'Checklist completed and details saved' : 'Checklist opened again')) form.setFieldValue('checklistCompleted', !on);
  };

  return (
    <Form form={form} layout="vertical" className="tf-form td-cards np-form" initialValues={initialValues(ticket)} onValuesChange={total} onFinish={() => void save()}>
      {/* Where this stands: what is still empty, or that it can be closed */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 12,
        background: missing.length ? '#fffbeb' : '#f0fdf4', border: `1px solid ${missing.length ? '#fde68a' : '#bbf7d0'}` }}>
        <span style={{ fontWeight: 600, color: missing.length ? '#92400e' : '#166534' }}>
          {missing.length ? `${missing.length} policy details left before closing:` : 'All policy details are filled in.'}
        </span>
        {missing.map((m) => <Tag key={m} bordered={false} color="warning" style={{ margin: 0 }}>{m}</Tag>)}
      </div>

      <Card tone="blue" icon="🛡️" title="Policy details">
        <div style={grid}>
          <Form.Item name="insurer" label="Insurer" rules={req} style={item}><Select showSearch options={insurers.map((i) => ({ value: i, label: i }))} placeholder="Select insurer" /></Form.Item>
          <Form.Item name="policyNumber" label="Policy Number" rules={req} style={item}><Input maxLength={80} /></Form.Item>
          <Form.Item name="coverType" label="Cover Type" rules={req} style={item}><Select options={COVERS} placeholder="Select cover" /></Form.Item>
          <Form.Item name="startDate" label="Policy Start Date" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
          <Form.Item name="expiryDate" label="Policy Expiry Date" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
          {cover !== 'Third Party' && <Form.Item name="idv" label="IDV (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>}
          <Form.Item name="ncbPercent" label="NCB %" rules={req} style={item}><InputNumber style={full} min={0} max={100} /></Form.Item>
        </div>
      </Card>

      <Card tone="green" icon="💰" title="Premium">
        <div style={grid}>
          <Form.Item name="netPremium" label="Net Premium (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>
          <Form.Item name="gst" label={`GST ${QUOTE_GST_PERCENT}% (INR)`} rules={req} style={item}><InputNumber style={full} min={0} /></Form.Item>
          <Form.Item name="totalPremium" label="Total Premium (INR)" rules={req} style={item}>
            <InputNumber style={{ ...full, fontWeight: 800, color: '#166534', background: '#f0fdf4' }} min={0} />
          </Form.Item>
          <Form.Item name="totalCommission" label="Total Commission (INR)" style={item}><InputNumber style={full} min={0} /></Form.Item>
        </div>
      </Card>

      <Card tone="amber" icon="🎁" title="Cashback to the customer"
        extra={<Form.Item name="hasCashback" valuePropName="checked" style={{ margin: 0 }}><Checkbox>Cashback given</Checkbox></Form.Item>}>
        {hasCashback && <PaymentBlock ticket={ticket} p="cashback" mode={cashbackMode} kind="CashbackProof" amountLabel="Cashback (INR)" onChanged={onSaved} />}
      </Card>

      <Card tone="purple" icon="📄" title="Customer policy copy and payment">
        <div className={`pay-confirm${complete ? ' is-done' : toFill.length ? '' : ' is-ready'}`} style={{ marginBottom: 16 }}>
          <Form.Item name="checklistCompleted" hidden><Input /></Form.Item>
          <Checkbox checked={complete} disabled={ticket.status === 'Closed' || toFill.length > 0} onChange={(e) => void tickChecklist(e.target.checked)}>
            All checklist is completed
          </Checkbox>
          {!complete && <div className="pay-confirm-why">{toFill.length ? `Still to fill: ${toFill.join(', ')}.` : 'Everything is in. Tick to confirm; it saves these details too.'}</div>}
        </div>
        <div style={grid}>
          <Form.Item label="Customer policy copy" required style={item}>
            <DocBox ticket={ticket} kind="PolicyCopy" onChanged={onSaved} short hint="" />
          </Form.Item>
          <Form.Item name="customerPayMode" label="Customer payment method" rules={req} style={item}>
            <Select options={CUSTOMER_PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="How did the customer pay?" />
          </Form.Item>
        </div>
      </Card>

      <Card tone="pink" icon="🤝" title="Referral commission"
        extra={<Form.Item name="isReferral" valuePropName="checked" style={{ margin: 0 }}><Checkbox>Came through an Askus Partner</Checkbox></Form.Item>}>
        {isReferral && (
          <PaymentBlock ticket={ticket} p="referral" mode={referralMode} kind="CommissionProof" amountLabel="Commission (INR)" onChanged={onSaved}
            lead={(
              <Form.Item name="referralPartnerId" label="Askus Partner" rules={[{ required: true, message: 'Select the partner' }]} style={item}
                tooltip={ticket.referredById ? 'Taken from this work item.' : 'Only partners already registered in the portal are listed.'}>
                <PartnerSelect disabled={!!ticket.referredById} />
              </Form.Item>
            )} />
        )}
      </Card>

      <Card tone="slate" icon="🗒️" title="Internal notes">
        <Form.Item name="internalNotes" rules={[{ required: true, whitespace: true, message: 'Required' }]} style={item}>
          <Input.TextArea rows={2} maxLength={1000} showCount placeholder="Notes for the team about this policy (not shown to the customer)" />
        </Form.Item>
      </Card>

      <Card tone="green" icon="💳" title="Payment collected">
        <PaymentCollected ticket={ticket} onSaved={onSaved} details={typed && toNewPolicy(typed)} saveDetails={store} />
      </Card>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Button type="primary" size="large" htmlType="submit" icon={<SaveOutlined />}>Save changes</Button>
      </div>
    </Form>
  );
}
