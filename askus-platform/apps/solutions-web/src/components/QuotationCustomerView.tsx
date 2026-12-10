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
    `Full details (PDF, valid till ${validTill}): ${url}`,
    '',
    'Reply to this message to go ahead with any one. - Askus Next Global Solutions',
  ].join('\n');
}

/**
 * The quotations as the customer sees them: only the customer's columns (no booked-via, OD discount, commission,
 * margin or grid points). Clicking a row opens how that premium is made up: OD, TP, GST and the total. Read-only; the figures are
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

  // Cover type and IDV that every insurer shares are stated once above the table (as in the customer PDF),
  // and their columns appear only when they differ from one insurer to another.
  const same = <T,>(v: (r: QuoteRow) => T) => {
    const vals = rows.map(v);
    return vals.every((x) => x === vals[0]) ? vals[0] : undefined;
  };
  const cover = same((r) => r.policyType?.trim() || undefined);
  const idv = same((r) => r.idv);
  const columns = [
    { title: 'Insurer', dataIndex: 'insurer', render: (v: string) => <strong>{v}</strong> },
    ...(cover ? [] : [{ title: 'Cover Type', dataIndex: 'policyType', render: (v?: string) => v || '—' }]),
    ...(idv != null ? [] : [{ title: 'IDV (₹)', dataIndex: 'idv', align: 'right' as const, render: inr }]),
    { title: 'OD Premium (₹)', dataIndex: 'odPremium', align: 'right' as const, render: inr },
    { title: 'TP Premium (₹)', dataIndex: 'tpPremium', align: 'right' as const, render: inr },
    { title: 'Total Premium (₹)', dataIndex: 'policyAmount', align: 'right' as const, render: (v?: number) => <strong>{inr(v)}</strong> },
    { title: 'Customer Discount (₹)', dataIndex: 'offer', align: 'right' as const, render: inr },
    { title: 'Customer Pays (₹)', dataIndex: 'payable', align: 'right' as const, render: (v?: number) => <strong style={{ color: '#166534' }}>{inr(v)}</strong> },
  ];

  /** OD on one side, TP on the other, then the totals across the bottom. */
  const breakdown = (r: QuoteRow) => {
    const p = quotePremium(r);
    if (!p) return <span style={{ color: '#64748b' }}>OD and TP are not entered for this quote yet.</span>;
    const od = r.odPremium ?? 0;
    const tp = r.tpPremium ?? 0;
    // GST split between the two sides so that they add up to exactly the GST on the whole premium.
    const odGst = Math.round((od * QUOTE_GST_PERCENT) / 100);
    const tpGst = p.gst - odGst;
    const line = (label: string, value: string, strong = false) => (
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px dashed #e2e8f0', fontWeight: strong ? 700 : 400 }}>
        <span>{label}</span><span>{value}</span>
      </div>
    );
    const side = (title: string, premium: number, gst: number) => (
      <div style={{ flex: 1, minWidth: 240, border: '1px solid #cbd5e1', borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
        <div style={{ background: '#1f6f78', color: '#fff', fontWeight: 700, fontSize: 13, textAlign: 'center', padding: '7px 0' }}>{title}</div>
        {line('Premium', inr(premium))}
        {line(`GST @ ${QUOTE_GST_PERCENT}%`, inr(gst))}
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: '#e8edf8', fontWeight: 700, color: '#1a2b63' }}>
          <span>Total incl. GST</span><span>{inr(premium + gst)}</span>
        </div>
      </div>
    );
    const chip = (label: string, value: string, bg: string, color = '#fff') => (
      <div style={{ flex: 1, minWidth: 160, background: bg, color, borderRadius: 8, padding: '10px 14px' }}>
        <div style={{ fontSize: 12, opacity: 0.85 }}>{label}</div>
        <div style={{ fontSize: 18, fontWeight: 700 }}>{value}</div>
      </div>
    );
    return (
      <div style={{ padding: '4px 8px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 12 }}>
          {side('OWN DAMAGE (OD)', od, odGst)}
          {side('THIRD PARTY (TP)', tp, tpGst)}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {chip('Total premium (incl. GST)', inr(p.total), '#132150')}
          {r.offer != null && chip('Customer discount', `– ${inr(r.offer)}`, '#f3f6fb', '#b42318')}
          {r.payable != null && chip('You pay', inr(r.payable), '#166534')}
        </div>
      </div>
    );
  };

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <div>
          {(cover || idv != null) && (
            <div style={{ fontSize: 13, marginBottom: 2 }}>
              {cover && <>Cover Type: <strong>{cover}</strong></>}
              {cover && idv != null && <span style={{ color: '#94a3b8' }}>{'   •   '}</span>}
              {idv != null && <>IDV: <strong>{inr(idv)}</strong></>}
            </div>
          )}
          <span style={{ fontSize: 12, color: '#64748b' }}>Click a company to see its OD, TP, GST and total premium.</span>
        </div>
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
