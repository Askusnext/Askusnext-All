import { useEffect, useState } from 'react';
import { Button, Checkbox, InputNumber, message } from 'antd';
import { api } from '../api/mockApi';
import type { Ticket } from '../types';
import { paymentBalance } from '../lib/paymentBalance';
import { missingPayouts, missingRepayment, withReferral, type NewPolicy } from '../lib/newPolicy';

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
  const saved = { amount: ticket.payment?.amount, cashbackAmount: ticket.payment?.cashbackAmount, collectedAmount: ticket.payment?.collectedAmount };
  const [draft, setDraft] = useState(saved);
  useEffect(() => { setDraft(saved); }, [ticket.id, saved.amount, saved.cashbackAmount, saved.collectedAmount]); // eslint-disable-line react-hooks/exhaustive-deps
  const policy = details ?? ticket.newPolicy;
  // The summary follows what is typed; closing only counts what has been saved.
  const balance = paymentBalance(ticket.ticketType, { ...ticket.payment, ...draft }, policy);
  const dirty = draft.amount !== saved.amount || draft.cashbackAmount !== saved.cashbackAmount || draft.collectedAmount !== saved.collectedAmount;
  const locked = saving || ticket.status === 'Closed';

  // "Payment collected" can only be ticked once the full amount is entered as received, and, for
  // insurance, once any cashback or referral commission it owes is itself entered as paid out.
  const payoutsOwed = insurance ? missingPayouts(withReferral(policy, ticket.referredById), ticket.documents) : [];
  // Money an employee put in is not collected until the customer has given it to them.
  const repayment = insurance ? missingRepayment(policy, ticket.documents) : [];
  const confirmed = ticket.payment?.collected === true;
  const canConfirm = balance.remaining <= 0 && payoutsOwed.length === 0 && repayment.length === 0;
  const confirmReason = balance.remaining > 0
    ? `Collect the full ${rupees(balance.remaining)} balance first.`
    : repayment.length
      ? `An Askus employee paid this. Still needed: ${repayment.join(', ')}.`
    : payoutsOwed.length
      ? `Pay out the cashback and referral commission first: ${payoutsOwed.join(', ')}.`
      : '';

  const update = async (changes: Partial<Ticket['payment']>, done: string, failed: string) => {
    setSaving(true);
    try {
      await api.updatePayment(ticket.id, changes);
      message.success(done);
      onSaved();
    } catch (e) {
      message.error(e instanceof Error ? e.message : failed);
    } finally {
      setSaving(false);
    }
  };

  const amounts = insurance
    ? { collectedAmount: draft.collectedAmount ?? 0 }
    : { amount: draft.amount ?? 0, cashbackAmount: draft.cashbackAmount ?? 0, collectedAmount: draft.collectedAmount ?? 0 };

  const confirm = async (collected: boolean) => {
    if (collected && saveDetails) {
      setSaving(true);
      try { await saveDetails(); } catch (e) {
        setSaving(false);
        message.error(e instanceof Error ? e.message : 'Could not save the policy details');
        return;
      }
    }
    await update({ ...(collected && dirty ? amounts : {}), collected },
      collected ? 'Payment collection confirmed' : 'Payment collection confirmation removed',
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
  const figures = [['Total', balance.total], ['Cashback', balance.cashback], ['Net payable', balance.netPayable], ['Collected', balance.collected]] as const;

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
        <div className="pay-amounts">
          {!insurance && field('amount', 'Total amount (INR)')}
          {!insurance && field('cashbackAmount', 'Cashback amount (INR)')}
          {field('collectedAmount', 'Collected so far (INR)')}
          <Button size="large" type={dirty ? 'primary' : 'default'} disabled={locked || !dirty} onClick={saveAmounts}>Save amounts</Button>
        </div>
        <div className={`pay-confirm${confirmed ? ' is-done' : canConfirm && !locked ? ' is-ready' : ''}`}>
          <Checkbox checked={confirmed} disabled={locked || (!confirmed && !canConfirm)} onChange={(e) => void confirm(e.target.checked)}>
            Payment collected
          </Checkbox>
          {!confirmed && confirmReason && <div className="pay-confirm-why">{confirmReason}</div>}
          {!confirmed && canConfirm && !locked && <div className="pay-confirm-why">Everything is in. Tick to confirm{saveDetails ? '; it saves these details too' : ''}.</div>}
        </div>
      </div>
    </div>
  );
}
