import { useState } from 'react';
import { Button, Card, Input, Modal, Segmented, message } from 'antd';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/mockApi';
import { noteSent } from '../api/sent';
import { paymentBalance } from '../lib/paymentBalance';
import { policyExpiry } from '../lib/policyExpiry';
import type { Ticket } from '../types';
import { askComment } from './askComment';
import SendToCustomer from './SendToCustomer';
import ShareLink from './ShareLink';

const day = (d: string) => dayjs(d).format('DD/MM/YYYY');
const WANTED = [['RC', 'RC'], ['Insurance', 'previous insurance copy'], ['Aadhaar', 'Aadhaar'], ['PAN', 'PAN']] as const;

/** What there is to remind this customer of, most pressing first, each with a message to start from. */
export function reminders(t: Ticket): { kind: string; text: string }[] {
  const hello = `Dear ${t.customerName || 'Customer'},`;
  const about = t.vehicleRegNo ? ` for ${t.vehicleRegNo}` : '';
  const out: { kind: string; text: string }[] = [];
  const { remaining } = paymentBalance(t.ticketType, t.payment, t.newPolicy);
  const link = t.payment?.linkUrl;
  if (remaining > 0) out.push({ kind: 'Payment', text: `${hello}\nYour payment of ₹${remaining.toLocaleString('en-IN')}${about} is pending. Please pay it so that we can complete your request.${link ? `\nPay here: ${link}` : ''}\n\nAskus (Ref: ${t.ticketNumber})` });
  if (t.ticketType === 'Insurance') {
    const expiry = policyExpiry(t);
    if (expiry) {
      const past = dayjs(expiry).isBefore(dayjs(), 'day');
      out.push({ kind: 'Renewal', text: `${hello}\nThe insurance${about} ${past ? 'expired' : 'expires'} on ${day(expiry)}. Please reply to this message to renew it${past ? '' : ' in time'}.\n\nAskus (Ref: ${t.ticketNumber})` });
    }
    const missing = WANTED.filter(([type]) => !t.documents.some((d) => d.type === type)).map(([, label]) => label);
    if (missing.length) out.push({ kind: 'Documents', text: `${hello}\nTo go ahead with the insurance${about} we still need: ${missing.join(', ')}. Please send clear photos or PDFs.\n\nAskus (Ref: ${t.ticketNumber})` });
  }
  return out.length ? out : [{ kind: 'General', text: `${hello}\nThis is a reminder about your request ${t.ticketNumber}: ${t.title}. Please reply to this message.\n\nAskus` }];
}

function Reminder({ ticket }: { ticket: Ticket }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const all = reminders(ticket);
  const pick = (k: string) => { setKind(k); setText(all.find((r) => r.kind === k)?.text ?? ''); };
  return (
    <>
      <Button block size="small" onClick={() => { pick(all[0].kind); setOpen(true); }}>Send reminder</Button>
      <Modal open={open} onCancel={() => setOpen(false)} footer={null} width={640} title={`Send reminder: ${ticket.customerName || ticket.customerMobile}`}>
        {all.length > 1 && <Segmented options={all.map((r) => r.kind)} value={kind} onChange={(v) => pick(String(v))} style={{ marginBottom: 10 }} />}
        <Input.TextArea aria-label="Message" rows={6} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} style={{ marginBottom: 10 }} />
        <div style={{ fontSize: 14, marginBottom: 8 }}>
          {ticket.customerMobile ? `Mobile ${ticket.customerMobile}. ` : 'No mobile number on this work item. '}Pick how to send it. The message opens in that app; press send there.
        </div>
        <ShareLink text={text} subject={`Reminder: ${ticket.ticketNumber}`} mobile={ticket.customerMobile} onSent={noteSent(ticket.id, 'reminder')} />
      </Modal>
    </>
  );
}

/** Nine months after it was made, a vehicle's next insurance work item can be created (the server has the same limit). */
export const canStartRenewal = (t: Ticket) => t.ticketType === 'Insurance' && !!t.vehicleRegNo && ['Resolved', 'Closed', 'Lost'].includes(t.status)
  && dayjs(t.createdAt).add(9, 'month').isBefore(dayjs());

export default function QuickActions({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const navigate = useNavigate();
  const [escalating, setEscalating] = useState(false);
  const finished = ['Closed', 'Lost'].includes(ticket.status);
  const copy = ticket.documents.filter((d) => d.type === 'PolicyCopy').at(-1);

  const escalate = async () => {
    const reason = await askComment(`Escalate ${ticket.ticketNumber}`, 1000, false, 'Escalate', 'What is the problem?');
    if (!reason) return;
    setEscalating(true);
    try {
      const { told, missed } = await api.escalateTicket(ticket.id, reason);
      if (told.length) message.success(`Escalated. ${told.join(', ')} ${told.length > 1 ? 'have' : 'has'} been told.`, 6);
      // Said plainly, so nobody waits for an answer that is not coming.
      if (missed.length) message.warning(`Escalated and marked Critical, but no message could be sent to ${missed.join(', ')}. Please call them.`, 10);
      if (!told.length && !missed.length) message.warning('Marked Critical, but there is no Admin above to tell. Please call them.', 10);
      onDone();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not escalate the work item');
    } finally {
      setEscalating(false);
    }
  };

  const remind = !finished && !!ticket.customerMobile;
  const sendCopy = ticket.ticketType === 'Insurance' && ticket.status !== 'Lost';
  const renew = canStartRenewal(ticket);
  if (!remind && !sendCopy && !renew && finished) return null;
  return (
    <Card size="small" title="Quick actions" style={{ borderRadius: 10 }}>
      <div className="quick-actions" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {remind && <Reminder ticket={ticket} />}
        {sendCopy && (
          <SendToCustomer ticket={ticket} docId={copy?.id} what="policy_copy" label="Send policy copy" buttonProps={{ block: true, size: 'small', icon: null }}
            disabledHint="Upload the customer policy copy in New Policy Details first" subject={`Insurance policy ${ticket.newPolicy?.policyNumber ?? ''} ${ticket.vehicleRegNo ?? ''}`.trim()}
            fileName={copy && /\.pdf$/i.test(copy.fileName) ? `Policy ${ticket.vehicleRegNo || ticket.ticketNumber}.pdf` : undefined}
            linkNote={`Sending “${copy?.fileName}”. The link opens it`}
            text={(url, till) => `Dear ${ticket.customerName || 'Customer'},\nYour insurance policy${ticket.vehicleRegNo ? ` for ${ticket.vehicleRegNo}` : ''} is ready.${ticket.newPolicy?.policyNumber ? `\nPolicy number: ${ticket.newPolicy.policyNumber}` : ''}${ticket.newPolicy?.expiryDate ? `\nValid until: ${day(ticket.newPolicy.expiryDate)}` : ''}\nOpen it here (until ${till}): ${url}\n\nAskus`} />
        )}
        {renew && <Button block size="small" onClick={() => navigate('/tickets/new?type=Insurance', { state: { vehicleRegNo: ticket.vehicleRegNo } })}>Start renewal</Button>}
        {!finished && <Button block size="small" danger loading={escalating} onClick={() => void escalate()}>Escalate work item</Button>}
      </div>
    </Card>
  );
}
