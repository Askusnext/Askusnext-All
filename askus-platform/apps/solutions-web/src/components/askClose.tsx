import { Form, Input, InputNumber, Modal, Select } from 'antd';
import { REFERRAL_MAX } from '../lib/quotes';

export interface CashbackPayment { mode: string; reference: string; paidOn: string }
export interface Cashback {
  customerAmount: number; partnerAmount: number; partnerName?: string | null;
  customerPayment?: CashbackPayment | null; partnerPayment?: CashbackPayment | null;
}

const paidText = (p?: CashbackPayment | null) => (p ? ` [${p.mode}, ${p.reference}, ${p.paidOn}]` : '');
export const cashbackText = (c: Cashback) =>
  `Customer ₹${c.customerAmount}${paidText(c.customerPayment)}, Business partner ₹${c.partnerAmount}${c.partnerName ? ` (${c.partnerName})` : ''}${paidText(c.partnerPayment)}`;

type Values = Cashback & { note: string; renewalDate?: string };

const isoDay = (d: Date) => d.toLocaleDateString('en-CA');

/**
 * A starting value for the new policy's expiry, for the person to check against the policy copy. A date already more than
 * a month ahead is kept; otherwise it is one term after the old expiry, or one term from today if that has passed.
 */
export function suggestExpiry(current: string, years = 1): string {
  const today = new Date();
  if (current > isoDay(new Date(today.getTime() + 30 * 86400000))) return current;
  const lapsed = !current || current < isoDay(today);
  const d = lapsed ? today : new Date(`${current}T00:00:00`);
  return isoDay(new Date(d.getFullYear() + years, d.getMonth(), d.getDate() - (lapsed ? 1 : 0)));
}

/** Asks for the new policy's expiry date, with a comment when the status is changing. Null if the person cancels. */
export function askExpiry(title: string, suggested: string, withComment = true): Promise<{ note: string; renewalDate: string } | null> {
  return new Promise((resolve) => {
    let renewalDate = suggested;
    let note = '';
    const ready = () => Boolean(renewalDate > isoDay(new Date()) && (!withComment || note));
    const modal = Modal.confirm({
      title,
      okText: 'Save',
      okButtonProps: { disabled: !ready() },
      content: (
        <>
          <p>New policy expiry date (check it against the policy copy)</p>
          <Input type="date" defaultValue={suggested} onChange={(e) => { renewalDate = e.target.value; modal.update({ okButtonProps: { disabled: !ready() } }); }} />
          {withComment && (
            <Input.TextArea rows={3} maxLength={1000} placeholder="Comment (required)" style={{ marginTop: 12 }}
              onChange={(e) => { note = e.target.value.trim(); modal.update({ okButtonProps: { disabled: !ready() } }); }} />
          )}
        </>
      ),
      onOk: () => resolve({ note, renewalDate }),
      onCancel: () => resolve(null),
    });
  });
}

/** Mode, reference number and date of one cashback payment; all required. */
function PaymentFields({ name, who }: { name: 'customerPayment' | 'partnerPayment'; who: string }) {
  const today = new Date().toLocaleDateString('en-CA');
  return (
    <>
      <Form.Item name={[name, 'mode']} label={`${who} payment mode`} rules={[{ required: true, message: 'Choose the mode.' }]}>
        <Select options={['UPI', 'Bank Transfer', 'Cheque', 'Cash'].map((v) => ({ value: v, label: v }))} />
      </Form.Item>
      <Form.Item name={[name, 'reference']} label={`${who} reference number`} rules={[{ required: true, whitespace: true, message: 'Enter the UTR / cheque / voucher number.' }]}>
        <Input maxLength={80} />
      </Form.Item>
      <Form.Item name={[name, 'paidOn']} label={`${who} paid on`} rules={[{ required: true, message: 'Enter the date.' }]}>
        <Input type="date" max={today} />
      </Form.Item>
    </>
  );
}

function CloseForm({ renewal, referral, withCashback, onForm }: { renewal?: string; referral?: string | null; withCashback: boolean; onForm: (form: ReturnType<typeof Form.useForm<Values>>[0]) => void }) {
  const [form] = Form.useForm<Values>();
  const customerAmount = Form.useWatch('customerAmount', form);
  const partnerAmount = Form.useWatch('partnerAmount', form);
  onForm(form);
  return (
    <Form form={form} layout="vertical" style={{ maxHeight: '60vh', overflowY: 'auto' }}
      initialValues={{ renewalDate: renewal === undefined ? undefined : suggestExpiry(renewal), partnerName: referral ?? undefined }}>
      {renewal !== undefined && (
        <Form.Item name="renewalDate" label="New policy expiry (next renewal date)" extra="Check it against the policy copy. Reminders start one month before."
          rules={[{ required: true, message: 'Enter the next renewal date.' }]}>
          <Input type="date" min={new Date(Date.now() + 86400000).toLocaleDateString('en-CA')} />
        </Form.Item>
      )}
      {withCashback && (
        <>
      <Form.Item name="customerAmount" label="Cashback to customer (₹)" extra="Enter 0 if none." rules={[{ required: true, message: 'Enter the amount, or 0.' }]}>
        <InputNumber min={0} max={10000000} style={{ width: '100%' }} />
      </Form.Item>
      {Number(customerAmount) > 0 && <PaymentFields name="customerPayment" who="Customer" />}
      <Form.Item name="partnerAmount" label="Cashback to business partner (₹)"
        extra={referral ? `Referred by ${referral}: enter the commission shared with them (0 if none, at most ₹1,000).` : 'Enter 0 if none, at most ₹1,000.'} rules={[{ required: true, message: 'Enter the amount, or 0.' }]}>
        <InputNumber min={0} max={REFERRAL_MAX} style={{ width: '100%' }} />
      </Form.Item>
      {Number(partnerAmount) > 0 && (
        <>
          <Form.Item name="partnerName" label="Business partner name" rules={[{ required: true, whitespace: true, message: 'Enter the partner’s name.' }]}>
            <Input maxLength={120} readOnly={!!referral} />
          </Form.Item>
          <PaymentFields name="partnerPayment" who="Partner" />
        </>
      )}
        </>
      )}
      <Form.Item name="note" label="Comment" rules={[{ required: true, whitespace: true, message: 'Add a comment.' }]}>
        <Input.TextArea rows={3} maxLength={1000} />
      </Form.Item>
    </Form>
  );
}

/**
 * Closing needs the cashback details (unless `withCashback` is false: an insurance item has them in its New Policy Details) and a comment; a policy also needs its next renewal date (pass its current expiry,
 * or '' if unknown, as `renewal`). Resolves with what was entered, or null if the person cancels.
 */
export function askClose(title: string, renewal?: string, referral?: string | null, withCashback = true): Promise<{ note: string; cashback?: Cashback; renewalDate?: string } | null> {
  return new Promise((resolve) => {
    let form: ReturnType<typeof Form.useForm<Values>>[0] | undefined;
    Modal.confirm({
      title,
      okText: 'Close ticket',
      width: 480,
      content: <CloseForm renewal={renewal} referral={referral} withCashback={withCashback} onForm={(f) => { form = f; }} />,
      // A rejected promise keeps the dialog open with the field errors showing.
      onOk: async () => {
        const { note, renewalDate, ...cashback } = await form!.validateFields();
        resolve({ note: note.trim(), cashback: withCashback ? cashback : undefined, renewalDate });
      },
      onCancel: () => resolve(null),
    });
  });
}
