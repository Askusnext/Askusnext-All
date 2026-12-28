import { Button, Popover, QRCode, Space, message } from 'antd';
import {
  CopyOutlined, GoogleOutlined, MailOutlined, MessageOutlined, QrcodeOutlined, SendOutlined, ShareAltOutlined, WhatsAppOutlined,
} from '@ant-design/icons';

import type { SentVia } from '../api/sent';

interface Props {
  /** The link, when there is one to copy or show as a QR code; the message must contain it. */
  url?: string;
  /** The ready-to-send message. */
  text: string;
  subject: string;
  mobile?: string | null;
  email?: string | null;
  /** Told which way was used, so it can be recorded. */
  onSent?: (via: SentVia) => void;
}

/** Digits with the India country code, as wa.me expects. Empty if it is not a usable number. */
export const waNumber = (mobile?: string | null) => {
  const d = (mobile ?? '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  return d.length === 12 && d.startsWith('91') ? d : '';
};

/**
 * The share targets. Each one opens the person's own app with the message filled in; they press send there, so nothing
 * leaves without them seeing it and no messaging provider is needed on the server.
 */
export function shareUrls({ url, text, subject, mobile, email }: Props) {
  const t = encodeURIComponent(text);
  const s = encodeURIComponent(subject);
  const to = encodeURIComponent(email ?? '');
  const phone = waNumber(mobile);
  return {
    whatsapp: `https://wa.me/${phone}?text=${t}`,
    sms: `sms:${phone ? `+${phone}` : ''}?&body=${t}`,
    email: `mailto:${to}?subject=${s}&body=${t}`,
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${to}&su=${s}&body=${t}`,
    telegram: `https://t.me/share/url?url=${encodeURIComponent(url ?? '')}&text=${t}`,
  };
}

const copy = async (value: string, what: string) => {
  try {
    await navigator.clipboard.writeText(value);
    message.success(`${what} copied`);
    return true;
  } catch {
    message.error('Could not copy. Select the text and copy it yourself.');
    return false;
  }
};

const open = (href: string) => window.open(href, '_blank', 'noopener,noreferrer');

export default function ShareLink(props: Props) {
  const links = shareUrls(props);
  const sent = (via: SentVia) => props.onSent?.(via);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    <Space wrap>
      <Button icon={<WhatsAppOutlined />} onClick={() => { open(links.whatsapp); sent('whatsapp'); }}>WhatsApp</Button>
      <Button icon={<MessageOutlined />} href={links.sms} onClick={() => sent('sms')}>SMS</Button>
      <Button icon={<MailOutlined />} href={links.email} onClick={() => sent('email')}>Email app</Button>
      <Button icon={<GoogleOutlined />} onClick={() => { open(links.gmail); sent('gmail'); }}>Gmail</Button>
      <Button icon={<SendOutlined />} onClick={() => { open(links.telegram); sent('telegram'); }}>Telegram</Button>
      {props.url && <Button icon={<CopyOutlined />} onClick={() => void copy(props.url!, 'Link').then((ok) => ok && sent('copy_link'))}>Copy link</Button>}
      <Button icon={<CopyOutlined />} onClick={() => void copy(props.text, 'Message').then((ok) => ok && sent('copy_message'))}>Copy message</Button>
      {props.url && <Popover trigger="click" onOpenChange={(on) => { if (on) sent('qr'); }} content={<div style={{ textAlign: 'center' }}><QRCode value={props.url} size={200} bordered={false} /><div style={{ fontSize: 14 }}>Customer scans to open the link</div></div>}>
        <Button icon={<QrcodeOutlined />}>QR code</Button>
      </Popover>}
      {canNativeShare && (
        // The phone's or computer's own share sheet: any other installed app.
        <Button icon={<ShareAltOutlined />} onClick={() => { navigator.share({ title: props.subject, text: props.text }).then(() => sent('share')).catch(() => undefined); }}>More apps</Button>
      )}
    </Space>
  );
}
