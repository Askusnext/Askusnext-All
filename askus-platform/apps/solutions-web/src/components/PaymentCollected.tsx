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
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
          {!insurance && field('amount', 'Total amount (INR)')}
          {!insurance && field('cashbackAmount', 'Cashback amount (INR)')}
          {field('collectedAmount', 'Collected so far (INR)')}
          <Button size="large" type={dirty ? 'primary' : 'default'} disabled={locked || !dirty} onClick={saveAmounts}>Save amounts</Button>
        </div>
        <Checkbox checked={ticket.payment?.collected === true} disabled={locked}
          onChange={(e) => void update({ collected: e.target.checked },
            e.target.checked ? 'Payment collection confirmed' : 'Payment collection confirmation removed',
            'Could not save payment collection confirmation')}>
          <b>Payment collected</b>
        </Checkbox>
      </div>
    </div>
  );
}
