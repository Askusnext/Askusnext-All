import { useState } from 'react';
import { Alert, Button, Modal, message } from 'antd';
import { DownloadOutlined, FilePdfOutlined, PictureOutlined } from '@ant-design/icons';
import { openWorkItemFile } from '../api/workItemFiles';
import SendToCustomer from './SendToCustomer';
import QuotationLetterpad from './QuotationLetterpad';
import { quotationImageUrl, quotationWebLink } from '../api/quotationLink';
import { quotePremium } from '../lib/quotes';
import type { QuoteRow, Ticket } from '../types';

const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

/** The WhatsApp / SMS / email text: one line per insurer, then the link to the web page. */
function quotationMessage(ticket: Ticket, rows: QuoteRow[], url: string, validTill: string) {
  const lines = rows.map((r, i) => {
    const p = quotePremium(r);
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
  const [loadingImage, setLoadingImage] = useState(false);
  const showImage = async () => {
    setLoadingImage(true);
    try { setImage(await quotationImageUrl(ticket.id)); }
    catch (e) { message.error(e instanceof Error ? e.message : 'Could not make the quotation image'); }
    finally { setLoadingImage(false); }
  };
  // Tapping the picture opens the page the customer gets: every company with its own Pay button.
  const openCustomerPage = async () => {
    try { window.open((await quotationWebLink(ticket.id)).url, '_blank', 'noopener'); }
    catch (e) { message.error(e instanceof Error ? e.message : 'Could not open the customer page'); }
  };
  const closeImage = () => { if (image) URL.revokeObjectURL(image); setImage(null); };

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
      <Modal open={!!image} onCancel={closeImage} width={700} title="Customer quotation image" style={{ top: 24 }}
        footer={<Button type="primary" icon={<DownloadOutlined />} href={image ?? undefined} download={`Quotation_${ticket.vehicleRegNo || ticket.ticketNumber}.png`}>Download image</Button>}>
        {image && (
          <div style={{ maxHeight: '68vh', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
            <img src={image} alt="Customer quotation" title="Click to open the customer's page" onClick={() => void openCustomerPage()} style={{ width: '100%', display: 'block', cursor: 'pointer' }} />
          </div>
        )}
        <div style={{ marginTop: 8, fontSize: 13, color: '#475569' }}>Click the picture to open the customer's page, where each company has its own Pay button. Download it to attach in WhatsApp.</div>
      </Modal>
      <QuotationLetterpad data={{
        customerName: ticket.customerName,
        vehicleRegNo: ticket.vehicleRegNo,
        makeModel: ticket.vehicleName,
        fuelType: ticket.insuranceDetails?.fuelType,
        expiryDate: ticket.policy?.expiryDate,
        quoteDate: ticket.quotationComparison?.quoteDate,
        ccGvw: ticket.quotationComparison?.ccGvw,
        rows,
      }} />
    </div>
  );
}
