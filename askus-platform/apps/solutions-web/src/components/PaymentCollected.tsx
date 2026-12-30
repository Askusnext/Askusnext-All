import { useEffect, useState } from 'react';
import { Button, Checkbox, DatePicker, InputNumber, Select, message } from 'antd';
import dayjs from 'dayjs';
import { api } from '../api/mockApi';
import type { Ticket } from '../types';
import { isSettled, paymentBalance, receiptsOf } from '../lib/paymentBalance';
import { askComment } from './askComment';
import { CUSTOMER_PAY_MODES, missingPayouts, missingRepayment, withReferral, type NewPolicy } from '../lib/newPolicy';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/**
 * `details` are the New Policy Details as they stand in the form this sits in, saved or not: the figures and the tick box
 * follow them at once. Ticking saves them first (`saveDetails`), so what was confirmed is always what is recorded.
 */
export default function PaymentCollected({ ticket, onSaved, details, saveDetails }: {
  ticket: Pick<Ticket, 'id' | 'status' | 'payment' | 'ticketType' | 'newPolicy' | 'documents' | 'referredById'>; onSaved: () => void;
  details?: NewPolicy; saveDetails?: () => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  const insurance = ticket.ticketType === 'Insurance' || ticket.ticketType === 'NewInsurance';
  const saved = { amount: ticket.payment?.amount, cashbackAmount: ticket.payment?.cashbackAmount };
  const [draft, setDraft] = useState(saved);
  useEffect(() => { setDraft(saved); }, [ticket.id, saved.amount, saved.cashbackAmount]); // eslint-disable-line react-hooks/exhaustive-deps
  const policy = details ?? ticket.newPolicy;
  // The summary follows what is typed; closing only counts what has been saved.
  const balance = paymentBalance(ticket.ticketType, { ...ticket.payment, ...draft }, policy);
  const dirty = draft.amount !== saved.amount || draft.cashbackAmount !== saved.cashbackAmount;
  // The tick only counts while it is true: with money still to come it shows as unticked, and the amounts can be put right.
  const confirmed = isSettled(ticket.ticketType, ticket.payment, policy);
  const finished = ticket.status === 'Closed' || ticket.status === 'Lost' || (ticket.status === 'Resolved' && confirmed);
  const locked = saving || confirmed || finished;
  const [receipt, setReceipt] = useState<{ amount: number | null; on: dayjs.Dayjs; mode?: string }>({ amount: null, on: dayjs() });
  const receipts = receiptsOf(ticket.payment);

  // "Payment collected" can only be ticked once the full amount is entered as received, and, for
  // insurance, once any cashback or referral commission it owes is itself entered as paid out.
  const payoutsOwed = insurance ? missingPayouts(withReferral(policy, ticket.referredById), ticket.documents) : [];
  // Money an employee put in is not collected until the customer has given it to them.
  const repayment = insurance ? missingRepayment(policy, ticket.documents) : [];
  const canConfirm = balance.remaining <= 0 && payoutsOwed.length === 0 && repayment.length === 0;
  const confirmReason = balance.remaining > 0
    ? `Collect the full ${rupees(balance.remaining)} balance first.`
    : repayment.length
      ? `An Askus employee paid this. Still needed: ${repayment.join(', ')}.`
    : payoutsOwed.length
      ? `Pay out the cashback and referral commission first: ${payoutsOwed.join(', ')}.`
      : '';

  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    setSaving(true);
    try {
      await action();
      message.success(done);
      onSaved();
      return true;
    } catch (e) {
      message.error(e instanceof Error ? e.message : failed);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const update = (changes: Parameters<typeof api.updatePayment>[1], done: string, failed: string) => run(() => api.updatePayment(ticket.id, changes), done, failed);

  const amounts = { amount: draft.amount ?? 0, cashbackAmount: draft.cashbackAmount ?? 0 };

  const addReceipt = async () => {
    const { amount, on, mode } = receipt;
    if (!amount) return;
    const added = await run(async () => {
      // The saved details still say all is paid; the ones typed here do not.
      if (saveDetails && isSettled(ticket.ticketType, ticket.payment, ticket.newPolicy)) await saveDetails();
      await api.addReceipt(ticket.id, { amount, receivedOn: on.format('YYYY-MM-DD'), mode });
    }, `${rupees(amount)} added`, 'Could not add the amount received');
    if (added) setReceipt({ amount: null, on: dayjs() });
  };

  const cancelReceipt = async (id: string, amount: number) => {
    const reason = await askComment(`Cancel the entry of ${rupees(amount)}?`, 500, false, 'Cancel entry', 'Reason');
    if (reason) await run(() => api.cancelReceipt(ticket.id, id, reason), 'Entry cancelled', 'Could not cancel the entry');
  };

  const confirm = async (collected: boolean) => {
    if (!collected) {
      const reason = await askComment('Untick "Payment collected"?', 500, false, 'Untick', 'Reason');
      if (reason) await update({ collected, reason }, 'Payment collection confirmation removed', 'Could not save payment collection confirmation');
      return;
    }
    if (saveDetails) {
      setSaving(true);
      try { await saveDetails(); } catch (e) {
        setSaving(false);
        message.error(e instanceof Error ? e.message : 'Could not save the policy details');
        return;
      }
    }
    await update({ ...(!insurance && dirty ? amounts : {}), collected }, 'Payment collection confirmed',
      'Could not save payment collection confirmation');
  };

  const saveAmounts = () => void update(amounts, 'Payment amounts saved', 'Could not save the payment amounts');

  const field = (key: keyof typeof draft, label: string) => (
    <label style={{ display: 'block', flex: '1 1 180px', maxWidth: 240 }}>
      <div style={{ color: '#475569', fontWeight: 600, marginBottom: 6 }}>{label}</div>
      <InputNumber aria-label={label} size="large" style={{ width: '100%' }} prefix="₹" placeholder="0" min={0} max={100_000_000} disabled={locked} value={draft[key] ?? null}
        onChange={(v) => setDraft((d) => ({ ...d, [key]: v ?? undefined }))}
        onPressEnter={(e) => { e.preventDefault(); saveAmounts(); }} />
    </label>
  );

  const pending = balance.remaining > 0;
  const figures = [['Total', balance.total], [balance.cashback > 0 && insurance && policy?.cashbackGiven === 'sent' ? 'Cashback (sent separately)' : 'Cashback', balance.cashback], ...(balance.referral > 0 ? [['Referral (taken off)', balance.referral] as const] : []), ['Net payable', balance.netPayable], ['Collected', balance.collected]] as const;

  return (
    <div style={{ marginBottom: 16, border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12, margin: 0, padding: '12px 16px', background: '#f8fafc' }}>
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt style={{ color: '#64748b', fontSize: 12.5 }}>{label}</dt>
            <dd style={{ margin: 0, fontSize: 18, fontWeight: label === 'Net payable' ? 800 : 600, color: '#0f172a' }}>{rupees(value)}</dd>
          </div>
        ))}
      </dl>
      <div role="status" style={{ padding: '8px 16px', fontWeight: 600, color: pending ? '#92400e' : '#166534', background: pending ? '#fffbeb' : '#f0fdf4', borderBlock: `1px solid ${pending ? '#fde68a' : '#bbf7d0'}` }}>
        {pending ? `Payment pending: ${rupees(balance.remaining)} remaining` : 'No balance pending'}
      </div>
      <div style={{ padding: '14px 16px' }}>
        {!insurance && (
          <div className="pay-amounts">
            {field('amount', 'Total amount (INR)')}
            {field('cashbackAmount', 'Cashback amount (INR)')}
            <Button size="large" type={dirty ? 'primary' : 'default'} disabled={locked || !dirty} onClick={saveAmounts}>Save amounts</Button>
          </div>
        )}
        {receipts.length > 0 && (
          <ul className="pay-list" aria-label="Money received">
            {receipts.map((r) => (
              <li key={r.id} className={r.cancelled ? 'is-cancelled' : undefined}>
                <strong>{rupees(r.amount)}</strong>
                <span className="pay-list-what">
                  {[r.receivedOn && dayjs(r.receivedOn).format('DD/MM/YYYY'), r.mode, r.byName].filter(Boolean).join(' · ')}
                  {r.cancelled && <em>Cancelled by {r.cancelled.byName}: {r.cancelled.reason}</em>}
                </span>
                {!r.cancelled && !r.transactionId && !confirmed && !['Closed', 'Lost'].includes(ticket.status) && (
                  <Button size="small" danger disabled={locked} aria-label={`Cancel the entry of ${rupees(r.amount)}`} onClick={() => void cancelReceipt(r.id, r.amount)}>Cancel entry</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!confirmed && !['Closed', 'Lost'].includes(ticket.status) && (
          <div className="pay-amounts">
            <label style={{ display: 'block', flex: '1 1 160px', maxWidth: 240 }}>
              <div style={{ color: '#475569', fontWeight: 600, marginBottom: 6 }}>Received now (INR)</div>
              <InputNumber aria-label="Received now (INR)" size="large" style={{ width: '100%' }} prefix="₹" min={0} max={100_000_000} precision={2} disabled={locked}
                placeholder={pending ? String(balance.remaining) : '0'} value={receipt.amount} onChange={(amount) => setReceipt((x) => ({ ...x, amount }))}
                onPressEnter={(e) => { e.preventDefault(); void addReceipt(); }} />
            </label>
            <label style={{ display: 'block', flex: '1 1 150px', maxWidth: 200 }}>
              <div style={{ color: '#475569', fontWeight: 600, marginBottom: 6 }}>Received on</div>
              <DatePicker aria-label="Received on" size="large" style={{ width: '100%' }} format="DD/MM/YYYY" allowClear={false} disabled={locked} value={receipt.on}
                disabledDate={(d) => d.isAfter(dayjs(), 'day')} onChange={(on) => on && setReceipt((x) => ({ ...x, on }))} />
            </label>
            <label style={{ display: 'block', flex: '1 1 150px', maxWidth: 200 }}>
              <div style={{ color: '#475569', fontWeight: 600, marginBottom: 6 }}>Paid by</div>
              <Select aria-label="Paid by" size="large" style={{ width: '100%' }} allowClear placeholder="Method" disabled={locked} value={receipt.mode}
                options={CUSTOMER_PAY_MODES.map((m) => ({ value: m, label: m }))} onChange={(mode) => setReceipt((x) => ({ ...x, mode }))} />
            </label>
            <Button size="large" type={receipt.amount ? 'primary' : 'default'} disabled={locked || !receipt.amount} onClick={() => void addReceipt()}>Add amount</Button>
          </div>
        )}
        <div className={`pay-confirm${confirmed ? ' is-done' : canConfirm && !locked ? ' is-ready' : ''}`}>
          <Checkbox checked={confirmed} disabled={saving || finished || (!confirmed && !canConfirm)} onChange={(e) => void confirm(e.target.checked)}>
            Payment collected
          </Checkbox>
          {confirmed && <div className="pay-confirm-why" style={{ color: '#166534' }}>{finished ? 'Locked. Reopen the work item to change the payment.' : 'The amounts are locked. Untick, with a reason, to change them.'}</div>}
          {!confirmed && confirmReason && <div className="pay-confirm-why">{confirmReason}</div>}
          {!confirmed && canConfirm && !locked && <div className="pay-confirm-why">Everything is in. Tick to confirm{saveDetails ? '; it saves these details too' : ''}.</div>}
        </div>
      </div>
    </div>
  );
}
