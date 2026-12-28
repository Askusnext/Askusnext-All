import { useState } from 'react';
import { Button, Modal, message, type ButtonProps } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import ShareLink from './ShareLink';
import ShareFile from './ShareFile';
import { customerFile, customerShareLink } from '../api/workItemFiles';
import { noteSent, type SentWhat } from '../api/sent';
import type { Ticket } from '../types';

interface Props {
  ticket: Ticket;
  /** The customer copy to send; the button is disabled until it exists. */
  docId?: string | null;
  label?: string;
  /** What is being sent, for the work item's log. */
  what?: SentWhat;
  subject: string;
  /** The message, given the link to the PDF. */
  text: (url: string, validTill: string) => string;
  /** Makes the link to send, when it is not the PDF itself. */
  makeLink?: () => Promise<{ url: string; expiresAt: string }>;
  linkNote?: string;
  /** Offer the PDF itself as well, under this file name. */
  fileName?: string;
  buttonProps?: ButtonProps;
  disabledHint?: string;
}

/**
 * Sends a customer copy (quotation or Premium Intimation PDF) on WhatsApp, SMS or email. It makes a 7-day link to the
 * PDF, then opens the chosen app with the customer's number and the message filled in; staff press send there.
 */
export default function SendToCustomer({ ticket, docId, what = 'quotation', label = 'Send to customer', subject, text, makeLink, linkNote = 'The link opens the PDF', fileName, buttonProps, disabledHint = 'Save first to make the customer PDF' }: Props) {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const openDialog = async () => {
    if (!docId) return;
    setBusy(true);
    setFile(null);
    if (fileName) {
      customerFile(ticket.id, docId, fileName).then(setFile).catch((e) => message.warning(`The PDF file is not available: ${e instanceof Error ? e.message : 'unknown error'}`));
    }
    try { setLink(await (makeLink ? makeLink() : customerShareLink(ticket.id, docId))); }
    catch (e) { message.error(e instanceof Error ? e.message : 'Could not make the link'); }
    finally { setBusy(false); }
  };

  const onSent = noteSent(ticket.id, what);
  const validTill = link ? dayjs(link.expiresAt).format('DD MMM YYYY') : '';
  return (
    <>
      <Button icon={<SendOutlined />} loading={busy} disabled={!docId} onClick={openDialog} {...buttonProps}
        title={docId ? undefined : disabledHint}>
        {label}
      </Button>
      <Modal open={!!link} onCancel={() => setLink(null)} footer={null} title={`${label}: ${ticket.customerName || ticket.customerMobile}`} width={640}>
        {link && (
          <>
            <div style={{ fontSize: 14, color: '#111827', marginBottom: 8 }}>
              {ticket.customerMobile ? `Mobile ${ticket.customerMobile}. ` : 'No mobile number on this work item. '}
              {linkNote} and works until {validTill}. Pick how to send it; the message opens ready, press send in that app.
            </div>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 14, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10, maxHeight: 220, overflow: 'auto' }}>
              {text(link.url, validTill)}
            </pre>
            {fileName && (
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Send the PDF file</div>
                {file
                  ? <ShareFile file={file} text={text(link.url, validTill)} onSent={onSent} />
                  : <span style={{ fontSize: 14 }}>Preparing the PDF…</span>}
                <div style={{ fontSize: 13 }}>To attach it on WhatsApp yourself: Download PDF, open the chat below, then attach the downloaded file.</div>
              </div>
            )}
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Or send the message with the link</div>
            <ShareLink url={link.url} subject={subject} mobile={ticket.customerMobile} text={text(link.url, validTill)} onSent={onSent} />
          </>
        )}
      </Modal>
    </>
  );
}
