import { useEffect, useState } from 'react';
import { Button, Checkbox, InputNumber, message } from 'antd';
import { api } from '../api/mockApi';
import type { Ticket } from '../types';
import { paymentBalance } from '../lib/paymentBalance';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export default function PaymentCollected({ ticket, onSaved }: { ticket: Pick<Ticket, 'id' | 'status' | 'payment' | 'ticketType' | 'newPolicy'>; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const insurance = ticket.ticketType === 'Insurance' || ticket.ticketType === 'NewInsurance';
  const saved = { amount: ticket.payment?.amount, cashbackAmount: ticket.payment?.cashbackAmount, collectedAmount: ticket.payment?.collectedAmount };
  const [draft, setDraft] = useState(saved);
  useEffect(() => { setDraft(saved); }, [ticket.id, saved.amount, saved.cashbackAmount, saved.collectedAmount]); // eslint-disable-line react-hooks/exhaustive-deps
  // The summary follows what is typed; closing only counts what has been saved.
  const balance = paymentBalance(ticket.ticketType, { ...ticket.payment, ...draft }, ticket.newPolicy);
  const dirty = draft.amount !== saved.amount || draft.cashbackAmount !== saved.cashbackAmount || draft.collectedAmount !== saved.collectedAmount;
  const locked = saving || ticket.status === 'Closed';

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

  const saveAmounts = () => void update(
    insurance
      ? { collectedAmount: draft.collectedAmount ?? 0 }
      : { amount: draft.amount ?? 0, cashbackAmount: draft.cashbackAmount ?? 0, collectedAmount: draft.collectedAmount ?? 0 },
    'Payment amounts saved', 'Could not save the payment amounts');

  const field = (key: keyof typeof draft, label: string) => (
    <label style={{ display: 'block' }}>
      <div style={{ color: '#475569', marginBottom: 4 }}>{label}</div>
      <InputNumber style={{ width: 170 }} min={0} max={100_000_000} disabled={locked} value={draft[key] ?? null}
        onChange={(v) => setDraft((d) => ({ ...d, [key]: v ?? undefined }))}
        onPressEnter={(e) => { e.preventDefault(); saveAmounts(); }} />
    </label>
  );

  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
        {!insurance && field('amount', 'Total amount (INR)')}
        {!insurance && field('cashbackAmount', 'Cashback amount (INR)')}
        {field('collectedAmount', 'Collected so far (INR)')}
        <Button disabled={locked || !dirty} onClick={saveAmounts}>Save amounts</Button>
      </div>
      <div style={{ marginBottom: 4 }}>
        Total {rupees(balance.total)} − Cashback {rupees(balance.cashback)} = <b>Net payable {rupees(balance.netPayable)}</b> · Collected {rupees(balance.collected)}
      </div>
      <div role="status" style={{ fontWeight: 600, marginBottom: 8, color: balance.remaining > 0 ? '#b45309' : '#166534' }}>
        {balance.remaining > 0 ? `Payment pending: ${rupees(balance.remaining)} remaining` : 'No balance pending'}
      </div>
      <Checkbox checked={ticket.payment?.collected === true} disabled={locked}
        onChange={(e) => void update({ collected: e.target.checked },
          e.target.checked ? 'Payment collection confirmed' : 'Payment collection confirmation removed',
          'Could not save payment collection confirmation')}>
        Payment collected
      </Checkbox>
      <div style={{ color: '#64748b', marginTop: 4 }}>
        An Admin or Super Admin can close this work item only when nothing is pending and this is ticked.
      </div>
    </div>
  );
}
