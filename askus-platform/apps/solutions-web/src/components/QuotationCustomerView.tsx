import { useState } from 'react';
import dayjs from 'dayjs';
import { Alert, Button, Modal, Space, message } from 'antd';
import { CopyOutlined, DownloadOutlined, FilePdfOutlined, PictureOutlined, ShareAltOutlined } from '@ant-design/icons';
import ShareLink from './ShareLink';
import { canShareFile, downloadFile } from './ShareFile';
import { openWorkItemFile } from '../api/workItemFiles';
import SendToCustomer from './SendToCustomer';
import QuotationLetterpad from './QuotationLetterpad';
import { quotationImageUrl, quotationWebLink } from '../api/quotationLink';
import { noteSent } from '../api/sent';
import { quotePremium } from '../lib/quotes';
import type { QuoteRow, Ticket } from '../types';

const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

/** The WhatsApp / SMS / email text: one line per insurer, then the link to the web page. */
function quotationMessage(ticket: Ticket, rows: QuoteRow[], url: string, validTill: string) {
  const goodsCarriage = ticket.insuranceDetails?.vehicleUsage === 'Goods Carrying';
  const lines = rows.map((r, i) => {
    const p = quotePremium(r, goodsCarriage);
    const parts = [p ? `OD ${inr(r.odPremium ?? 0)}, TP ${inr(r.tpPremium ?? 0)}, total premium ${inr(p.total)}` : `Total premium ${inr(r.policyAmount)}`];
    if (r.offer) parts.push(`discount ${inr(r.offer)}`);
    if (r.payable != null) parts.push(`you pay ${inr(r.payable)}`);
    return `${i + 1}. ${r.insurer}${r.policyType ? ` ${r.policyType}` : ''}${r.idv ? ` (IDV ${inr(r.idv)})` : ''}: ${parts.join(', ')}`;
  });
  return [
    `Dear ${ticket.customerName || 'Customer'},`,
    `Here are your motor insurance quotations for ${ticket.vehicleRegNo || 'your vehicle'}:`,
    ...lines,
    '',
    `Tap to see the full details of each company (valid till ${validTill}): ${url}`,
    '',
    'Reply to this message to go ahead with any one. - Askus Next Global Solutions',
  ].join('\n');
}

/**
 * The quotations as the customer sees them, on the Askus letterhead: the same component as the web page behind the
 * link they are sent. Read-only; the figures are entered on the "Internal Quotes" tab.
 */
export default function QuotationCustomerView({ ticket }: { ticket: Ticket }) {
  const rows = ticket.quotationComparison?.rows ?? [];
  const doc = ticket.documents.find((d) => d.type === 'QuotationCustomer');
  const [image, setImage] = useState<string | null>(null);
  // What goes with the picture when it is sent: the picture as a file, and the customer's link with its message.
  const [share, setShare] = useState<{ file: File; text: string; url: string } | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);
  const onSent = noteSent(ticket.id, 'quotation');
  const showImage = async () => {
    setLoadingImage(true);
    try {
      const url = await quotationImageUrl(ticket.id);
      const blob = await (await fetch(url)).blob();
      const link = await quotationWebLink(ticket.id);
      const file = new File([blob], `Quotation_${ticket.vehicleRegNo || ticket.ticketNumber}.png`, { type: 'image/png' });
      setShare({ file, url: link.url, text: quotationMessage(ticket, rows, link.url, dayjs(link.expiresAt).format('DD MMM YYYY')) });
      setImage(url);
    }
    catch (e) { message.error(e instanceof Error ? e.message : 'Could not make the quotation image'); }
    finally { setLoadingImage(false); }
  };
  const shareImage = () => {
    if (!share) return;
    navigator.share({ files: [share.file], text: share.text }).then(() => onSent('share')).catch((e) => {
      if ((e as Error).name !== 'AbortError') message.error('Could not share the picture. Copy or download it and attach it instead.');
    });
  };
  const copyImage = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': share.file })]);
      onSent('copy_image');
      message.success('Picture copied. Paste it into the WhatsApp or email message.');
    } catch { message.error('This browser could not copy the picture. Download it instead.'); }
  };
  // Tapping the picture opens the page the customer gets: every company with its own Pay button.
  const openCustomerPage = async () => {
    try { window.open((await quotationWebLink(ticket.id)).url, '_blank', 'noopener'); }
    catch (e) { message.error(e instanceof Error ? e.message : 'Could not open the customer page'); }
  };
  const closeImage = () => { if (image) URL.revokeObjectURL(image); setImage(null); setShare(null); };

  if (!rows.length) {
    return (
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="No quotations yet"
        description='Add the insurance companies on the "Internal Quotes" tab and save. They appear here for the customer.' />
    );
  }

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginBottom: 12 }}>
        <Button icon={<FilePdfOutlined />} disabled={!doc}
          title={doc ? undefined : 'Save the quotations on the Internal Quotes tab again to make the customer PDF'}
          onClick={() => doc && openWorkItemFile(ticket.id, doc.id)}>
          View customer quotation PDF
        </Button>
        <Button icon={<PictureOutlined />} loading={loadingImage} onClick={() => void showImage()}>View customer quotation image</Button>
        <SendToCustomer ticket={ticket} docId={doc?.id} label="Send quotations" fileName={`Insurance_Quotation_${ticket.vehicleRegNo || ticket.ticketNumber}.pdf`} makeLink={() => quotationWebLink(ticket.id)}
          linkNote="The link opens a web page where the customer can open each company"
          subject={`Motor insurance quotations for ${ticket.vehicleRegNo || ticket.ticketNumber}`}
          text={(url, till) => quotationMessage(ticket, rows, url, till)} />
      </div>
      <Modal open={!!image} onCancel={closeImage} width={720} title="Send the customer quotation image" style={{ top: 24 }} footer={null}>
        {image && (
          <div style={{ maxHeight: '48vh', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <img src={image} alt="Customer quotation" title="Click to open the customer's page" onClick={() => void openCustomerPage()} style={{ width: '100%', display: 'block', cursor: 'pointer' }} />
          </div>
        )}
        {share && (
          <>
            <div style={{ margin: '12px 0 6px', fontWeight: 700 }}>Send the picture</div>
            <Space wrap>
              {canShareFile(share.file) && <Button type="primary" icon={<ShareAltOutlined />} onClick={shareImage}>Send image (WhatsApp, Mail…)</Button>}
              <Button icon={<CopyOutlined />} onClick={() => void copyImage()}>Copy image</Button>
              <Button icon={<DownloadOutlined />} onClick={() => { downloadFile(share.file); onSent('download'); }}>Download</Button>
            </Space>
            <div style={{ margin: '12px 0 6px', fontWeight: 700 }}>Or send the message with the customer's link</div>
            <ShareLink url={share.url} subject={`Motor insurance quotations for ${ticket.vehicleRegNo || ticket.ticketNumber}`} mobile={ticket.customerMobile} text={share.text} onSent={onSent} />
            <div style={{ marginTop: 8, fontSize: 13, color: '#475569' }}>
              The link opens the page where each company has its own Pay button. To send the picture in WhatsApp from a computer, copy it and paste it into the chat, then send the link too.
            </div>
          </>
        )}
      </Modal>
      <QuotationLetterpad data={{
        customerName: ticket.customerName,
        vehicleRegNo: ticket.vehicleRegNo,
        makeModel: ticket.vehicleName,
        fuelType: ticket.insuranceDetails?.fuelType,
        expiryDate: ticket.policy?.expiryDate,
        quoteDate: ticket.quotationComparison?.quoteDate,
        ccGvw: ticket.quotationComparison?.ccGvw,
        goodsCarriage: ticket.insuranceDetails?.vehicleUsage === 'Goods Carrying',
        rows,
      }} />
    </div>
  );
}
