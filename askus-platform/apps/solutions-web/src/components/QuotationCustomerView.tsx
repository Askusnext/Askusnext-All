import { Alert, Button, Table } from 'antd';
import { FilePdfOutlined } from '@ant-design/icons';
import { openWorkItemFile } from '../api/workItemFiles';
import SendToCustomer from './SendToCustomer';
import { QUOTE_GST_PERCENT, quotePremium } from '../lib/quotes';
import type { QuoteRow, Ticket } from '../types';

const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

/** The WhatsApp / SMS / email text: one line per insurer, then the link to the full PDF. */
function quotationMessage(ticket: Ticket, rows: QuoteRow[], url: string, validTill: string) {
  const lines = rows.map((r, i) => {
    const p = quotePremium(r);
    const parts = [p ? `OD ${inr(r.odPremium ?? 0)}${r.odDiscount != null ? ` (${r.odDiscount}% OD discount)` : ''}, TP ${inr(r.tpPremium ?? 0)}, total premium ${inr(p.total)}` : `Total premium ${inr(r.policyAmount)}`];
    if (r.offer) parts.push(`discount ${inr(r.offer)}`);
    if (r.payable != null) parts.push(`you pay ${inr(r.payable)}`);
    return `${i + 1}. ${r.insurer}${r.policyType ? ` ${r.policyType}` : ''}${r.idv ? ` (IDV ${inr(r.idv)})` : ''}: ${parts.join(', ')}`;
  });
  return [
    `Dear ${ticket.customerName || 'Customer'},`,
    `Here are your motor insurance quotations for ${ticket.vehicleRegNo || 'your vehicle'}:`,
    ...lines,
    '',
    `Full details (PDF, valid till ${validTill}): ${url}`,
    '',
    'Reply to this message to go ahead with any one. - Askus Next Global Solutions',
  ].join('\n');
}

/**
 * The quotations as the customer sees them: only the customer's columns (no percentage, commission, margin or grid
 * points). Clicking a row opens how that premium is made up: OD, TP, GST and the total. Read-only; the figures are
 * entered on the "Internal Quotes" tab, and saving there makes this PDF too.
 */
export default function QuotationCustomerView({ ticket }: { ticket: Ticket }) {
  const rows = ticket.quotationComparison?.rows ?? [];
  const doc = ticket.documents.find((d) => d.type === 'QuotationCustomer');

  if (!rows.length) {
    return (
      <Alert type="info" showIcon style={{ marginBottom: 16 }}
        message="No quotations yet"
        description='Add the insurance companies on the "Internal Quotes" tab and save. They appear here for the customer.' />
    );
  }

  const columns = [
    // The same columns, in the same order, as the PDF sent to the customer.
    { title: 'Insurer', dataIndex: 'insurer', render: (v: string) => <strong>{v}</strong> },
    { title: 'Booked Via', dataIndex: 'partner', render: (v?: string) => v || '—' },
    { title: 'Cover Type', dataIndex: 'policyType', render: (v?: string) => v || '—' },
    { title: 'IDV (₹)', dataIndex: 'idv', align: 'right' as const, render: inr },
    { title: 'OD Premium (₹)', dataIndex: 'odPremium', align: 'right' as const, render: inr },
    { title: 'OD Discount (%)', dataIndex: 'odDiscount', align: 'right' as const, render: (v?: number) => (v == null ? '—' : `${v}%`) },
    { title: 'TP Premium (₹)', dataIndex: 'tpPremium', align: 'right' as const, render: inr },
    { title: 'Total Premium (₹)', dataIndex: 'policyAmount', align: 'right' as const, render: (v?: number) => <strong>{inr(v)}</strong> },
    { title: 'Customer Discount (₹)', dataIndex: 'offer', align: 'right' as const, render: inr },
    { title: 'Customer Pays (₹)', dataIndex: 'payable', align: 'right' as const, render: (v?: number) => <strong style={{ color: '#166534' }}>{inr(v)}</strong> },
  ];

  const breakdown = (r: QuoteRow) => {
    const p = quotePremium(r);
    if (!p) return <span style={{ color: '#64748b' }}>OD and TP are not entered for this quote yet.</span>;
    const line = (label: string, value: string, strong = false) => (
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px dashed #e2e8f0', fontWeight: strong ? 700 : 400 }}>
        <span>{label}</span><span>{value}</span>
      </div>
    );
    return (
      <div style={{ maxWidth: 420, padding: '4px 8px' }}>
        {line('Own Damage (OD) premium', inr(r.odPremium ?? 0))}
        {line('Third Party (TP) premium', inr(r.tpPremium ?? 0))}
        {line('Net premium (OD + TP)', inr(p.net))}
        {line(`GST @ ${QUOTE_GST_PERCENT}%`, inr(p.gst))}
        {line('Total premium', inr(p.total), true)}
        {r.offer != null && line('Customer discount', `– ${inr(r.offer)}`)}
        {r.payable != null && line('You pay', inr(r.payable), true)}
      </div>
    );
  };

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 12, color: '#64748b' }}>Click a company to see its OD, TP, GST and total premium.</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button icon={<FilePdfOutlined />} disabled={!doc}
            title={doc ? undefined : 'Save the quotations on the Askus tab again to make the customer PDF'}
            onClick={() => doc && openWorkItemFile(ticket.id, doc.id)}>
            View customer quotation PDF
          </Button>
          <SendToCustomer ticket={ticket} docId={doc?.id} label="Send quotations"
            subject={`Motor insurance quotations for ${ticket.vehicleRegNo || ticket.ticketNumber}`}
            text={(url, till) => quotationMessage(ticket, rows, url, till)} />
        </div>
      </div>
      <Table<QuoteRow>
        size="small" pagination={false} scroll={{ x: true }}
        rowKey={(r) => r.insurer}
        columns={columns}
        dataSource={rows}
        expandable={{ expandedRowRender: breakdown, expandRowByClick: true }}
      />
    </div>
  );
}
