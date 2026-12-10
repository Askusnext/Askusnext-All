import { useState } from 'react';
import { Button, Input, InputNumber, Tooltip, message } from 'antd';
import { DeleteOutlined, FilePdfOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useMutation } from '../hooks';
import { api } from '../api/mockApi';
import { openWorkItemFile } from '../api/workItemFiles';
import { quotePremium } from '../lib/quotes';
import type { QuoteRow, QuotationComparisonData, Ticket } from '../types';

/** A customer is offered quotes from at least this many different insurance companies. */
export const MIN_QUOTES = 4;
const MAX_QUOTES = 15;

const emptyRow = (): QuoteRow => ({ insurer: '' });
const companyKey = (r: QuoteRow) => r.insurer.trim().toLowerCase();

type NumKey = 'idv' | 'odPremium' | 'tpPremium' | 'policyAmount' | 'commission' | 'margin' | 'offer' | 'payable' | 'odDiscount';
type TextKey = 'insurer' | 'partner' | 'policyType' | 'percentage' | 'gridPoints';

const COLUMNS: { title: string; key: NumKey | TextKey; num?: boolean; width: number; placeholder?: string }[] = [
  { title: 'Insurance Company', key: 'insurer', width: 160, placeholder: 'e.g. ICICI Lombard' },
  { title: 'Partners', key: 'partner', width: 120 },
  { title: 'Policy Type', key: 'policyType', width: 130 },
  { title: 'IDV', key: 'idv', num: true, width: 110 },
  { title: 'OD (₹)', key: 'odPremium', num: true, width: 100 },
  { title: 'TP (₹)', key: 'tpPremium', num: true, width: 100 },
  { title: 'Policy Amount (₹)', key: 'policyAmount', num: true, width: 120 },
  { title: 'Percentage', key: 'percentage', width: 110, placeholder: 'OD-25% TP-35%' },
  { title: 'Commission (₹)', key: 'commission', num: true, width: 110 },
  { title: 'Margin (₹)', key: 'margin', num: true, width: 100 },
  { title: 'Offer (₹)', key: 'offer', num: true, width: 100 },
  { title: 'Payable (₹)', key: 'payable', num: true, width: 110 },
  { title: 'OD Discount (%)', key: 'odDiscount', num: true, width: 100 },
  { title: 'Grid Points', key: 'gridPoints', width: 120 },
];

/**
 * Askus's own comparison of the quotes gathered for this vehicle: one row per insurance company, with the
 * commission, margin and offer behind each. For staff only; it is never sent to the customer.
 */
export default function QuotationComparisonEditor({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const saved = ticket.quotationComparison;
  const [data, setData] = useState<QuotationComparisonData>(() => {
    const rows = saved?.rows?.length ? saved.rows : [];
    return {
      quoteDate: saved?.quoteDate ?? dayjs().format('DD-MM-YYYY'),
      ccGvw: saved?.ccGvw ?? '',
      rows: [...rows, ...Array.from({ length: Math.max(0, MIN_QUOTES - rows.length) }, emptyRow)],
    };
  });
  const [savedDocId, setSavedDocId] = useState<string | null>(
    ticket.documents.find((d) => d.type === 'QuotationComparison')?.id ?? null,
  );
  const { mutate: save, loading } = useMutation(api.saveQuotationComparison);

  const setRow = (i: number, patch: Partial<QuoteRow>) =>
    setData((d) => ({ ...d, rows: d.rows.map((r, ri) => (ri === i ? { ...r, ...patch } : r)) }));
  const addRow = () => setData((d) => ({ ...d, rows: [...d.rows, emptyRow()] }));
  const removeRow = (i: number) => setData((d) => ({ ...d, rows: d.rows.filter((_, ri) => ri !== i) }));

  const filled = data.rows.filter((r) => r.insurer.trim());
  const companies = new Set(filled.map(companyKey)).size;
  const duplicate = companies < filled.length;

  const handleSave = async () => {
    if (duplicate) { message.error('Each row must be a different insurance company.'); return; }
    if (companies < MIN_QUOTES) { message.error(`Add quotations from at least ${MIN_QUOTES} different insurance companies (${companies} added).`); return; }
    const r = await save(ticket.id, { ...data, rows: filled.map((row) => ({ ...row, insurer: row.insurer.trim() })) });
    if (!r) { message.error('Could not save the quotations'); return; }
    message.success(`${filled.length} quotations saved`);
    setSavedDocId(r.documentId);
    onSaved();
  };

  const cell = { padding: 4, borderBottom: '1px solid #e5e7eb', verticalAlign: 'top' as const };
  const head = { ...cell, padding: '8px 6px', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 600, textAlign: 'left' as const, whiteSpace: 'nowrap' as const };

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: companies >= MIN_QUOTES && !duplicate ? '#166534' : '#b91c1c' }}>
          {duplicate ? 'The same insurance company is entered twice' : `${companies} of at least ${MIN_QUOTES} insurance companies`}
        </span>
        <span style={{ fontSize: 12, color: '#64748b' }}>Askus only. Policy Amount = OD + TP + 18% GST, filled in automatically.</span>
        <div style={{ flex: 1 }} />
        <label style={{ fontSize: 12 }}>Date <Input size="small" style={{ width: 110 }} value={data.quoteDate} onChange={(e) => setData({ ...data, quoteDate: e.target.value })} /></label>
        <label style={{ fontSize: 12 }}>SC/CC/GVW <Input size="small" style={{ width: 100 }} value={data.ccGvw} onChange={(e) => setData({ ...data, ccGvw: e.target.value })} /></label>
        {savedDocId && (
          <Button icon={<FilePdfOutlined />} onClick={() => openWorkItemFile(ticket.id, savedDocId)}>View PDF</Button>
        )}
        <Button type="primary" icon={<SaveOutlined />} loading={loading} onClick={handleSave}>Save quotations</Button>
      </div>

      <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 8 }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: COLUMNS.reduce((s, c) => s + c.width, 40) }}>
          <thead>
            <tr>
              <th style={{ ...head, width: 28 }}>#</th>
              {COLUMNS.map((c) => <th key={c.key} style={{ ...head, width: c.width }}>{c.title}</th>)}
              <th style={{ ...head, width: 36 }} />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i} style={{ background: i % 2 ? '#f8fafc' : '#fff' }}>
                <td style={{ ...cell, padding: '9px 6px', fontSize: 12, color: '#64748b' }}>{i + 1}</td>
                {COLUMNS.map((c) => (
                  <td key={c.key} style={cell}>
                    {c.key === 'policyAmount' && quotePremium(r) ? (
                      <div style={{ padding: '3px 6px', fontSize: 13, fontWeight: 600 }}>
                        ₹{quotePremium(r)!.total.toLocaleString('en-IN')}
                      </div>
                    ) : c.num ? (
                      <InputNumber size="small" min={0} max={c.key === 'odDiscount' ? 100 : undefined} style={{ width: '100%' }}
                        value={r[c.key as NumKey] ?? null}
                        onChange={(v) => setRow(i, { [c.key]: v ?? undefined } as Partial<QuoteRow>)} />
                    ) : (
                      <Input size="small" maxLength={c.key === 'insurer' ? 60 : 40} placeholder={c.placeholder}
                        value={(r[c.key as TextKey] as string | undefined) ?? ''}
                        onChange={(e) => setRow(i, { [c.key]: e.target.value } as Partial<QuoteRow>)} />
                    )}
                  </td>
                ))}
                <td style={cell}>
                  <Tooltip title={data.rows.length <= MIN_QUOTES ? `At least ${MIN_QUOTES} rows` : 'Remove row'}>
                    <Button size="small" type="text" danger icon={<DeleteOutlined />}
                      disabled={data.rows.length <= MIN_QUOTES} onClick={() => removeRow(i)} />
                  </Tooltip>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button style={{ marginTop: 10 }} icon={<PlusOutlined />} disabled={data.rows.length >= MAX_QUOTES} onClick={addRow}>
        Add insurance company
      </Button>
    </div>
  );
}
