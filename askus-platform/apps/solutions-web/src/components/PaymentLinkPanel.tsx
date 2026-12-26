import { useState } from 'react';
import { Button, Input, InputNumber, Space, message } from 'antd';
import { LinkOutlined } from '@ant-design/icons';
import { STAFF_KEYS, authFetch } from '../api/session';
import { hasPermission } from '../access';
import { useAppSelector } from '../store';
import { noteSent } from '../api/sent';
import ShareLink from './ShareLink';
import type { Ticket } from '../types';

export const paymentMessage = (name: string, amount: number, url: string, ref: string) =>
  `Hello${name ? ` ${name}` : ''}, please complete your payment of ₹${amount.toLocaleString('en-IN')} using this link: ${url} (ref ${ref}). — AskUs`;

/** Create (through the gateway) or paste a payment link for a work item, then share it. */
export default function PaymentLinkPanel({ ticket, onSaved, bare }: { ticket: Ticket; onSaved: () => void; bare?: boolean }) {
  const canEdit = hasPermission(useAppSelector((s) => s.auth.user), 'payments');
  const { linkUrl, linkAmount } = ticket.payment;
  const [amount, setAmount] = useState<number | null>(linkAmount ?? (ticket.payment.amount || null));
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async (method: 'POST' | 'PUT', url?: string) => {
    if (!amount || amount < 1) { message.error('Enter the amount first'); return; }
    setBusy(true);
    try {
      await authFetch(STAFF_KEYS, '/payments/link', { method, body: { ticketId: ticket.id, amount, ...(url ? { url } : {}) } });
      message.success('Payment link saved. Share it below.');
      setManual('');
      onSaved();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Could not save the payment link');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={bare ? { marginBottom: 12 } : { marginTop: 16, border: '1px solid #dbeafe', borderRadius: 10, padding: 14 }}>
      {!bare && <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 10 }}>🔗 Payment link</div>}
      {canEdit && (
        <Space direction="vertical" style={{ width: '100%', marginBottom: linkUrl ? 14 : 0 }}>
          <Space wrap>
            <InputNumber min={1} value={amount} onChange={(v) => setAmount(v === null ? null : Number(v))} prefix="₹" placeholder="Amount" style={{ width: 160 }} aria-label="Payment amount" />
            <Button type="primary" icon={<LinkOutlined />} loading={busy} onClick={() => send('POST')}>{linkUrl ? 'Create new link' : 'Create payment link'}</Button>
          </Space>
          <Space.Compact style={{ width: '100%' }}>
            <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or paste a link you already have (https://… or upi://…)" aria-label="Existing payment link" />
            <Button disabled={!manual.trim()} loading={busy} onClick={() => send('PUT', manual.trim())}>Save link</Button>
          </Space.Compact>
        </Space>
      )}
      {linkUrl && linkAmount ? (
        <>
          <div style={{ fontSize: 14, marginBottom: 10, wordBreak: 'break-all' }}>
            <strong>₹{linkAmount.toLocaleString('en-IN')}</strong> · <a href={linkUrl} target="_blank" rel="noreferrer" style={{ color: '#1e40af' }}>{linkUrl}</a>
          </div>
          <ShareLink url={linkUrl} subject={`Payment link for ${ticket.ticketNumber}`} mobile={ticket.customerMobile}
            text={paymentMessage(ticket.customerName, linkAmount, linkUrl, ticket.ticketNumber)} onSent={noteSent(ticket.id, 'payment_link')} />
        </>
      ) : !canEdit && <div style={{ fontSize: 14, color: '#111827' }}>No payment link yet. It needs the Payments permission to create one.</div>}
    </div>
  );
}
