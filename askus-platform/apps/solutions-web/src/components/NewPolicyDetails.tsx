import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Button, Checkbox, ConfigProvider, DatePicker, Form, Input, InputNumber, Radio, Select, Tag, message } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import type { QuoteRow, Ticket } from '../types';
import { api } from '../api/mockApi';
import { GENERAL_INSURERS } from '../lib/insurers';
import { CUSTOMER_PAY_MODES, NCB_STEPS, PAY_MODES, UPI_ID, fromQuote, givenBeyondCommission, missingNewPolicy, needsProof, noReferralDue, quotedInsurers, quoteFor, policyProblems, quoteLabel, quotesOf, wholeYears, withReferral, type NewPolicy } from '../lib/newPolicy';
import { saveOver } from '../lib/saveOver';
import { previousExpiryOf } from '../lib/policyExpiry';
import { COVERS } from './InsuranceCoverFields';
import { NO_REFERRAL_UP_TO, isThirdParty, QUOTE_GST_PERCENT, REFERRAL_MAX, referralCommission } from '../lib/quotes';
import PartnerSelect from './PartnerSelect';
import AssigneeSelect from './AssigneeSelect';
import type { WorkItemFileKind } from '../api/workItemFiles';
import DocBox from './DocBox';
import PaymentCollected from './PaymentCollected';

const full = { width: '100%' };
const DATE = 'YYYY-MM-DD';
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0 14px' } as const;
const item = { marginBottom: 10 } as const;
/** The details that can no longer be changed: on a resolved work item, those already filled in. */
const Locked = createContext<ReadonlySet<string>>(new Set());
const lockedDetails = (t: Ticket) => new Set(t.status !== 'Resolved' ? [] : Object.entries(t.newPolicy ?? {})
  .filter(([k, v]) => v != null && v !== '' && k !== 'internalNotes' && k !== 'overlapOk' && !(v === false && (k === 'staffRepaid' || k === 'isReferral'))).map(([k]) => k));
/** A form field that is greyed out once it is locked. `lock` names the detail a field without a name of its own changes. */
function Item({ lock, ...p }: ComponentProps<typeof Form.Item> & { lock?: string }) {
  const locked = useContext(Locked).has(lock ?? String(p.name));
  return <ConfigProvider componentDisabled={locked || undefined}><Form.Item {...p} /></ConfigProvider>;
}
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

type DateKeys = 'startDate' | 'expiryDate' | 'cashbackPaidOn' | 'referralPaidOn' | 'staffRepaidOn';
type FormValues = Omit<NewPolicy, DateKeys> & Partial<Record<DateKeys, Dayjs>>;

/** What the form starts with: what was saved, else what the work item already knows (chosen insurer, cover, quote premium, referral). */
function initialValues(t: Ticket): FormValues {
  const saved = t.newPolicy;
  const d = t.insuranceDetails;
  const pick = <K extends keyof NewPolicy>(k: K, fallback?: NewPolicy[K]) => (saved && saved[k] != null ? saved[k] : fallback);
  const day = (v?: string) => (v ? dayjs(v) : undefined);
  const quotes = t.quotationComparison?.rows ?? [];
  // With quotes in hand, the insurer chosen earlier only counts if it is one of them.
  // The very quote the customer paid online, while it is still that company's.
  const paidRow = t.payment?.quoteRow != null ? quotes[t.payment.quoteRow] : undefined;
  const chosen = paidRow && paidRow.insurer.trim() === t.payment?.insurer?.trim() ? paidRow : quotes.length ? quoteFor(quotes, t.payment?.insurer, d?.newCoverType) : undefined;
  const start: FormValues = {
    insurer: pick('insurer', quotes.length ? chosen?.insurer.trim() : t.payment?.insurer),
    policyNumber: pick('policyNumber'),
    coverType: pick('coverType', d?.newCoverType),
    startDate: day(saved?.startDate),
    expiryDate: day(saved?.expiryDate),
    overlapOk: pick('overlapOk'),
    idv: pick('idv', d?.newIdv ?? undefined),
    ncbPercent: pick('ncbPercent'),
    netPremium: pick('netPremium', t.policy?.netPremium || undefined),
    gst: pick('gst', t.policy?.gst || undefined),
    totalPremium: pick('totalPremium', t.policy?.totalPremium || undefined),
    totalCommission: pick('totalCommission'),
    internalNotes: pick('internalNotes'),
    customerPayMode: pick('customerPayMode', t.payment?.paymentMode),
    paidByStaff: pick('paidByStaff', false),
    staffPayerId: pick('staffPayerId'),
    staffRepaid: pick('staffRepaid'),
    staffRepaidMode: pick('staffRepaidMode'),
    staffRepaidUpiId: pick('staffRepaidUpiId'),
    staffRepaidReference: pick('staffRepaidReference'),
    staffRepaidOn: day(saved?.staffRepaidOn),
    hasCashback: pick('hasCashback', false),
    cashbackAmount: pick('cashbackAmount'),
    // Older details that describe a payment do not say whether it was also taken off: staff have to choose.
    cashbackGiven: pick('cashbackGiven', saved?.hasCashback && (saved.cashbackMode || saved.cashbackPaidOn || saved.cashbackReference) ? undefined : 'discount'),
    cashbackMode: pick('cashbackMode'),
    cashbackReference: pick('cashbackReference'),
    cashbackPaidOn: day(saved?.cashbackPaidOn),
    // The work item's own referral wins, so one chosen after these details were saved is not missed.
    isReferral: !!t.referredById || !!saved?.isReferral,
    referralPartnerId: t.referredById ?? saved?.referralPartnerId,
    referralCommission: pick('referralCommission'),
    referralGiven: pick('referralGiven', 'sent'),
    referralMode: pick('referralMode'),
    referralReference: pick('referralReference'),
    referralPaidOn: day(saved?.referralPaidOn),
  };
  return !saved && chosen ? { ...start, ...fromQuote(chosen, { idv: start.idv, goodsCarriage: t.insuranceDetails?.vehicleUsage === 'Goods Carrying' }) } : start;
}

/** The form's values the way they are stored. */
const toNewPolicy = (v: FormValues): NewPolicy => {
  const fmt = (d?: Dayjs) => d?.format(DATE);
  return {
    ...v, startDate: fmt(v.startDate), expiryDate: fmt(v.expiryDate), cashbackPaidOn: fmt(v.cashbackPaidOn), referralPaidOn: fmt(v.referralPaidOn), staffRepaidOn: fmt(v.staffRepaidOn),
    hasCashback: !!v.hasCashback, isReferral: !!v.isReferral,
  };
};

const refLabel = (mode?: string) => (mode === 'Online payment link' ? 'Payment link' : mode === 'Cheque' ? 'Cheque number' : 'UTR / transaction ID');

/** One payment: amount, mode, and (for an online payment) the link or UTR and a screenshot. Used for the customer cashback and the referral commission. */
function PaymentBlock({ ticket, p, mode, kind, amountLabel, amountHint, nothingDue, unpaid, onChanged, lead, after }: {
  ticket: Ticket; p: 'cashback' | 'referral'; mode?: string; kind: WorkItemFileKind; amountLabel: string; amountHint?: string; nothingDue?: string; unpaid?: boolean; onChanged: () => void; lead?: ReactNode; after?: ReactNode;
}) {
  const amount = p === 'cashback' ? 'cashbackAmount' : 'referralCommission';
  const req = [{ required: true, message: 'Required' }];
  const amountRule = [{ required: true, message: p === 'cashback' ? 'Enter the cashback amount' : 'Enter the referral commission' }, { type: 'number' as const, min: 1, message: 'Must be more than 0' }];
  // An amount saved before the limit stays as it is; nothing above it can be typed in.
  const max = p === 'referral' ? Math.max(REFERRAL_MAX, ticket.newPolicy?.referralCommission ?? 0) : undefined;
  return (
    <div style={grid}>
      {lead}
      <Item name={amount} label={amountLabel} tooltip={amountHint} rules={nothingDue ? [] : amountRule} extra={nothingDue} style={item}><InputNumber style={full} min={0} max={max} /></Item>
      {after}
      {!nothingDue && !unpaid && <>
      <Item name={`${p}Mode`} label="Mode of payment" rules={req} style={item}><Select options={PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="Select mode" /></Item>
      <Item name={`${p}PaidOn`} label="Paid on" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" disabledDate={(d) => d.isAfter(dayjs(), 'day')} /></Item>
      {mode && mode !== 'Cash' && (
        <Item name={`${p}Reference`} label={refLabel(mode)} rules={needsProof(mode) ? req : []} style={item}>
          <Input maxLength={300} placeholder={mode === 'Online payment link' ? 'https://…' : undefined} />
        </Item>
      )}
      {needsProof(mode) && (
        <Item label="Payment screenshot" required style={item}>
          <DocBox ticket={ticket} kind={kind} onChanged={onChanged} short hint="" />
        </Item>
      )}
      </>}
    </div>
  );
}

/** The issued policy and what was paid out on it: every part is entered here and saved together; the work item cannot be closed until all are filled. */
export default function NewPolicyDetails({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const [form] = Form.useForm<FormValues>();
  // A file upload refreshes the ticket; only a change to the saved details resets the form, and never over something being typed.
  const savedKey = JSON.stringify(ticket.newPolicy ?? null) + (ticket.referredById ?? '');
  const dirty = useRef(false);
  // What was saved and what the form showed when this person started: the server keeps what others changed since.
  const base = useRef<{ was: object; seen: object }>({ was: {}, seen: {} });
  const start = (t: Ticket) => {
    const values = initialValues(t);
    form.setFieldsValue(values);
    base.current = { was: { newPolicy: t.newPolicy ?? null, referredById: t.referredById ?? null }, seen: { newPolicy: toNewPolicy(values) } };
    dirty.current = false;
  };
  const [othersSaved, setOthersSaved] = useState(false);
  useEffect(() => { if (dirty.current) setOthersSaved(true); else start(ticket); }, [ticket.id, savedKey, form]); // eslint-disable-line react-hooks/exhaustive-deps
  const cover = Form.useWatch('coverType', form);
  const hasCashback = Form.useWatch('hasCashback', form);
  const cashbackMode = Form.useWatch('cashbackMode', form);
  const isReferral = Form.useWatch('isReferral', form);
  const referralMode = Form.useWatch('referralMode', form);
  const paidByStaff = Form.useWatch('paidByStaff', form);
  const staffRepaid = Form.useWatch('staffRepaid', form);
  const staffRepaidMode = Form.useWatch('staffRepaidMode', form);
  // Everything typed so far, so the payment box below reacts at once instead of after Save changes.
  const typed = Form.useWatch([], form) as FormValues | undefined;
  const req = [{ required: true, message: 'Required' }];
  // Only the companies in Internal Quotes (and one already saved here); every insurer while there are no quotes.
  const quotes = ticket.quotationComparison?.rows ?? [];
  const quoted = quotedInsurers(quotes);
  const insurers = [...new Set((quoted.length ? [...quoted, ticket.newPolicy?.insurer] : [ticket.payment?.insurer, ...GENERAL_INSURERS]).filter(Boolean) as string[])];
  const missing = missingNewPolicy(withReferral(ticket.newPolicy, ticket.referredById), ticket.documents);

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

  /** Fills in what the insurer's quote says; `keepCover` leaves the cover just chosen as it is. */
  const fill = (insurer?: string, coverType?: string, keepCover = false) => {
    const quote = quoteFor(quotes, insurer, coverType);
    if (quote) fillFrom(quote, keepCover ? coverType : undefined);
  };
  const fillFrom = (quote: QuoteRow, coverType?: string) => {
    dirty.current = true;
    const v = form.getFieldsValue();
    const values = fromQuote(quote, { cashbackPaid: !!(v.cashbackPaidOn || v.cashbackReference), idv: ticket.insuranceDetails?.newIdv ?? undefined, goodsCarriage: ticket.insuranceDetails?.vehicleUsage === 'Goods Carrying' });
    form.setFieldsValue(coverType ? { ...values, coverType } : values);
    message.success({ key: 'from-quote', content: `Filled in from the ${quote.insurer.trim()} quote. Check the details, then save.` });
  };
  /** A company that quoted both kinds of cover has two sets of figures: changing the kind brings in the other one. */
  const changed = (c: Partial<FormValues>) => {
    dirty.current = true;
    total(c);
    if (!c.coverType || isThirdParty({ policyType: c.coverType }) === isThirdParty({ policyType: cover })) return;
    const insurer = form.getFieldValue('insurer') as string | undefined;
    const quote = quoteFor(quotes, insurer, c.coverType);
    if (quote && isThirdParty(quote) === isThirdParty({ policyType: c.coverType })) fill(insurer, c.coverType, true);
  };

  // The same company quoted through more than one place: staff say which of them this policy is.
  const options = quotesOf(quotes, typed?.insurer, typed?.coverType);
  const current = options.findIndex((r) => r.policyAmount === typed?.totalPremium && r.commission === typed?.totalCommission);

  // The quote this policy came from. A commission entered there after these details were saved still fills an empty box here;
  // an amount typed in is never replaced.
  const samePremium = options.filter((r) => r.policyAmount === typed?.totalPremium);
  const source = samePremium.length === 1 ? samePremium[0] : options.length === 1 ? options[0] : undefined;
  const quotedCommission = source?.commission;
  useEffect(() => {
    if (quotedCommission != null && form.getFieldValue('totalCommission') == null) form.setFieldValue('totalCommission', quotedCommission);
  }, [quotedCommission, savedKey, form]);

  // The partner's commission follows the slab, until someone types their own amount or it has been paid.
  const totalCommission = Form.useWatch('totalCommission', form);
  const slabAmount = useRef<number>();
  useEffect(() => {
    if (!isReferral) return;
    const now: Partial<FormValues> = form.getFieldsValue(true);
    const next = totalCommission != null ? referralCommission(totalCommission) : undefined;
    const typedIn = now.referralCommission != null && now.referralCommission !== slabAmount.current;
    if (!typedIn && !now.referralPaidOn && !now.referralReference) form.setFieldValue('referralCommission', next);
    slabAmount.current = next;
  }, [isReferral, totalCommission, form]);

  const locked = lockedDetails(ticket);
  const cashbackGiven = typed?.cashbackGiven;
  const beyond = typed ? givenBeyondCommission(typed as unknown as NewPolicy) : 0;
  const loss = beyond > 0 && (
    <div role="alert" style={{ marginTop: 4, padding: '8px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontWeight: 600 }}>
      Cashback and referral commission together are ₹{beyond.toLocaleString('en-IN')} more than the total commission of ₹{typed?.totalCommission?.toLocaleString('en-IN')}. Lower them to save.
    </div>
  );
  // Each box holds only its own amount; the sum shows at once when the whole amount was typed into both.
  const toCustomer = typed?.hasCashback ? typed.cashbackAmount ?? 0 : 0;
  const toPartner = typed?.isReferral ? typed.referralCommission ?? 0 : 0;
  const rs = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  // Both come out of the total commission; what is left is ours.
  const profit = !beyond && typed?.totalCommission != null && toCustomer + toPartner > 0 && (
    <div style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534' }}>
      Total commission {rs(typed.totalCommission)}{toCustomer > 0 && ` − cashback ${rs(toCustomer)}`}{toPartner > 0 && ` − referral ${rs(toPartner)}`} = <b>Profit {rs(Math.round((typed.totalCommission - toCustomer - toPartner) * 100) / 100)}</b>
    </div>
  );
  const givenTotal = toCustomer > 0 && toPartner > 0 && (
    <div style={{ marginTop: 4, padding: '8px 12px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a' }}>
      Customer {rs(toCustomer)} + Askus Partner {rs(toPartner)} = <b>{rs(toCustomer + toPartner)} given in all</b>. Enter only each one's own share.
    </div>
  );
  const store = async () => {
    const newPolicy = toNewPolicy(form.getFieldsValue());
    const t = await saveOver((overwrite) => api.updateTicket(ticket.id, { newPolicy, ...base.current, ...(overwrite ? { overwrite } : {}) } as Partial<Ticket>));
    dirty.current = false;
    setOthersSaved(false);
    if (t?.newPolicy) start({ ...ticket, newPolicy: t.newPolicy, referredById: t.referredById });
    return t;
  };
  // What cannot be right in the details typed so far. The server refuses these; dates that are not whole years are only pointed out.
  const now = typed && toNewPolicy(typed);
  const oldExpiry = previousExpiryOf(ticket);
  const wrong = now ? policyProblems(now, dayjs().format(DATE), oldExpiry).map((p) => p.text) : [];
  const overlap = now ? policyProblems({ ...now, overlapOk: undefined }, dayjs().format(DATE), oldExpiry).some((p) => p.keys.includes('overlapOk')) : false;
  if (now && !wrong.length && !wholeYears(now)) wrong.push('These dates are not a whole number of years. Check them against the policy copy.');
  const save = async () => {
    try {
      await store();
      message.success('New policy details saved');
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save the policy details');
    }
  };
  return (
    <Locked.Provider value={locked}>
    <Form form={form} layout="vertical" className="tf-form td-cards np-form" initialValues={initialValues(ticket)} onValuesChange={changed} onFinish={() => void save()}>
      {/* Where this stands: what is still empty, or that it can be closed */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 12,
        background: missing.length ? '#fffbeb' : '#f0fdf4', border: `1px solid ${missing.length ? '#fde68a' : '#bbf7d0'}` }}>
        <span style={{ fontWeight: 600, color: missing.length ? '#92400e' : '#166534' }}>
          {missing.length ? `${missing.length} policy details left before closing:` : 'All policy details are filled in.'}
        </span>
        {missing.map((m) => <Tag key={m} bordered={false} color="warning" style={{ margin: 0 }}>{m}</Tag>)}
      </div>

      {othersSaved && (
        <div role="status" style={{ padding: '10px 14px', borderRadius: 12, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontWeight: 600 }}>
          Someone else saved this work item while you were typing. What you typed is still here; when you save, what they filled in is kept too.
        </div>
      )}

      <Card tone="blue" icon="🛡️" title="Policy details">
        <div style={grid}>
          <Item name="insurer" label="Insurer" rules={req} style={item}
            tooltip={quoted.length ? 'The insurers in Internal Quotes. Choosing one fills in its cover, IDV, premium, commission and cashback.' : 'No Internal Quotes saved yet, so every insurer is listed.'}>
            <Select showSearch options={insurers.map((i) => ({ value: i, label: i }))} placeholder="Select insurer" onSelect={(v: string) => fill(v, form.getFieldValue('coverType'))} />
          </Item>
          {options.length > 1 && (
            <Item lock="insurer" label="Booked Via" style={item} tooltip="This company has more than one quote. Choosing one fills in its cover, IDV, premium, commission and cashback.">
              <Select aria-label="Booked Via" placeholder="Select the quote used" popupMatchSelectWidth={false} value={current < 0 ? undefined : current}
                options={options.map((r, i) => ({ value: i, label: quoteLabel(r) }))} onChange={(i: number) => fillFrom(options[i])} />
            </Item>
          )}
          <Item name="policyNumber" label="Policy Number" rules={req} style={item}><Input maxLength={80} /></Item>
          <Item name="coverType" label="Cover Type" rules={req} style={item}><Select options={COVERS} placeholder="Select cover" /></Item>
          <Item name="startDate" label="Policy Start Date" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Item>
          <Item name="expiryDate" label="Policy Expiry Date" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Item>
          {cover !== 'Third Party' && <Item name="idv" label="IDV (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Item>}
          <Item name="ncbPercent" label="NCB %" rules={req} style={item}><Select options={NCB_STEPS.map((n) => ({ value: n, label: `${n}%` }))} placeholder="Select NCB" /></Item>
        </div>
        {(wrong.length > 0 || overlap) && (
          <div role="alert" style={{ padding: '8px 12px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontWeight: 600 }}>
            {wrong.map((text) => <div key={text}>{text}</div>)}
            {overlap && <Item name="overlapOk" valuePropName="checked" style={{ margin: 0 }}><Checkbox>I checked: the policy copy really shows this start date</Checkbox></Item>}
          </div>
        )}
      </Card>

      <Card tone="green" icon="💰" title="Premium">
        <div style={grid}>
          <Item name="netPremium" label="Net Premium (INR)" rules={req} style={item}><InputNumber style={full} min={0} /></Item>
          <Item name="gst" label={`GST ${QUOTE_GST_PERCENT}% (INR)`} rules={req} style={item}><InputNumber style={full} min={0} /></Item>
          <Item name="totalPremium" label="Total Premium (INR)" rules={req} style={item}>
            <InputNumber style={{ ...full, fontWeight: 800, color: '#166534', background: '#f0fdf4' }} min={0} />
          </Item>
          <Item name="totalCommission" label="Total Commission (INR)" style={item} tooltip="Filled in from Internal Quotes. You can change it."
            extra={totalCommission == null && source && quotedCommission == null ? 'No commission % in this quote. Enter it in Internal Quotes, or type the amount here.' : undefined}><InputNumber style={full} min={0} /></Item>
        </div>
      </Card>

      <Card tone="amber" icon="🎁" title="Cashback to the customer"
        extra={<Item name="hasCashback" valuePropName="checked" style={{ margin: 0 }}><Checkbox>Cashback given</Checkbox></Item>}>
        {hasCashback && <PaymentBlock ticket={ticket} p="cashback" mode={cashbackMode} kind="CashbackProof" amountLabel="Cashback (INR)" onChanged={onSaved} unpaid={cashbackGiven !== 'sent'} after={(
          <Item name="cashbackGiven" label="How is it given?" rules={[{ required: true, message: 'Choose one' }]} style={{ ...item, gridColumn: '1 / -1' }}
            extra={cashbackGiven === 'sent' ? 'The customer pays the full premium; you send the cashback to them.' : cashbackGiven === 'discount' ? 'The customer pays the premium less this amount. Do not send it to them as well.' : 'Choose only one, or the customer gets it twice.'}>
            <Radio.Group options={[{ value: 'discount', label: 'Taken off the payment' }, { value: 'sent', label: 'Sent separately' }]} />
          </Item>
        )} />}
        {hasCashback && loss}
        {!isReferral && profit}
      </Card>

      <Card tone="purple" icon="📄" title="Customer policy copy and payment"
        extra={<Item name="paidByStaff" valuePropName="checked" style={{ margin: 0 }}><Checkbox>Online payment paid by Askus employee</Checkbox></Item>}>
        <div style={grid}>
          <Item label="Customer policy copy" required style={item}>
            <DocBox ticket={ticket} kind="PolicyCopy" onChanged={onSaved} short hint="" />
          </Item>
          <Item name="customerPayMode" label="Customer payment method" rules={req} style={item}>
            <Select options={CUSTOMER_PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="How did the customer pay?" />
          </Item>
        </div>
        {paidByStaff && (
          <div style={grid}>
            <Item name="staffPayerId" label="Which employee paid?" rules={[{ required: true, message: 'Select the employee who paid' }]} style={item}>
              <AssigneeSelect placeholder="Select the employee" saved={{ id: ticket.newPolicy?.staffPayerId, name: ticket.newPolicy?.staffPayerName }} />
            </Item>
            <Item name="staffRepaid" label="Money received from the customer?" rules={[{ required: true, message: 'Choose Yes or Not yet' }]} style={item}>
              <Radio.Group options={[{ value: true, label: 'Yes' }, { value: false, label: 'Not yet' }]} />
            </Item>
            {staffRepaid === false && (
              <div role="alert" style={{ gridColumn: '1 / -1', padding: '8px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontWeight: 600 }}>
                Payment not received from the customer. This work item cannot be resolved or closed until it is.
              </div>
            )}
            {staffRepaid && (
              <Item name="staffRepaidMode" label="How did the customer pay the employee?" rules={req} style={item}>
                <Select options={CUSTOMER_PAY_MODES.map((m) => ({ value: m, label: m }))} placeholder="Select mode" />
              </Item>
            )}
          </div>
        )}
        {paidByStaff && staffRepaid && needsProof(staffRepaidMode) && (
          <div style={grid}>
            {staffRepaidMode === 'UPI' && (
              <Item name="staffRepaidUpiId" label="Customer's UPI ID" normalize={(v: string) => v.trim()} rules={[{ pattern: UPI_ID, message: 'It looks like name@bank' }]} style={item}>
                <Input maxLength={100} placeholder="name@bank (optional)" />
              </Item>
            )}
            <Item name="staffRepaidOn" label="Customer paid on" rules={req} style={item}><DatePicker style={full} format="DD/MM/YYYY" disabledDate={(d) => d.isAfter(dayjs(), 'day')} /></Item>
            <Item name="staffRepaidReference" label={refLabel(staffRepaidMode)} rules={req} style={item}>
              <Input maxLength={300} placeholder={staffRepaidMode === 'Online payment link' ? 'https://…' : undefined} />
            </Item>
            <Item label="Customer payment screenshot" required style={item}>
              <DocBox ticket={ticket} kind="PaymentProof" onChanged={onSaved} short hint="" />
            </Item>
          </div>
        )}
      </Card>

      <Card tone="pink" icon="🤝" title="Referral commission"
        extra={<Item name="isReferral" valuePropName="checked" style={{ margin: 0 }}><Checkbox>Came through an Askus Partner</Checkbox></Item>}>
        {isReferral && (
          <PaymentBlock ticket={ticket} p="referral" mode={referralMode} kind="CommissionProof" amountLabel="Commission (INR)" onChanged={onSaved} amountHint="Filled in from the Total Commission: 40% of the Askus share. You can change it, up to ₹1,000."
            nothingDue={typed && noReferralDue(typed) ? `No referral commission up to ₹${NO_REFERRAL_UP_TO} of total commission.` : undefined}
            lead={(
              <Item name="referralPartnerId" label="Askus Partner" rules={[{ required: true, message: 'Select the partner' }]} style={item}
                tooltip={ticket.referredById ? 'Taken from this work item.' : 'Only partners already registered in the portal are listed.'}>
                <PartnerSelect disabled={!!ticket.referredById} />
              </Item>
            )}
            unpaid={typed?.referralGiven === 'discount'}
            after={typed && noReferralDue(typed) ? undefined : (
              <Item name="referralGiven" label="How is the partner paid?" rules={[{ required: true, message: 'Choose one' }]} style={{ ...item, gridColumn: '1 / -1' }}
                extra={typed?.referralGiven === 'discount' ? 'The payment came in less this amount as well. Do not pay it to the partner again.' : 'You pay the partner separately. The customer\'s payment is not reduced.'}>
                <Radio.Group options={[{ value: 'discount', label: 'Taken off the payment' }, { value: 'sent', label: 'Paid separately' }]} />
              </Item>
            )} />
        )}
        {givenTotal}
        {isReferral && profit}
      </Card>

      {!hasCashback && loss}

      <Card tone="slate" icon="🗒️" title="Internal notes">
        <Item name="internalNotes" rules={[{ required: true, whitespace: true, message: 'Required' }]} style={item}>
          <Input.TextArea rows={2} maxLength={1000} showCount placeholder="Notes for the team about this policy (not shown to the customer)" />
        </Item>
      </Card>

      <Card tone="green" icon="💳" title="Payment collected">
        <PaymentCollected ticket={ticket} onSaved={onSaved} details={typed && toNewPolicy(typed)} saveDetails={store} />
      </Card>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Button type="primary" size="large" htmlType="submit" icon={<SaveOutlined />}>Save changes</Button>
      </div>
    </Form>
    </Locked.Provider>
  );
}
