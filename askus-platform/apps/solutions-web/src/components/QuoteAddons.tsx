import { useState } from 'react';
import { AutoComplete, Button, InputNumber, Modal, Select } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { isThirdParty } from '../lib/quotes';
import type { QuoteAddon, QuoteRow } from '../types';

const COMMON = ['Zero Depreciation', 'Engine Protect', 'Return to Invoice', 'Roadside Assistance', 'Consumables', 'NCB Protect', 'Key Replacement', 'PA Owner Driver', 'Legal Liability to Driver', 'Tyre Protector', 'Loss of Personal Belongings', 'Daily Allowance', 'RIM Damage Cover'];

/** The add-ons of one insurer's quote. Their amounts are part of the OD / TP premium typed in the table. */
export default function QuoteAddons({ row, onChange }: { row: QuoteRow; onChange: (addons: QuoteAddon[] | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const list = row.addons ?? [];
  const tpOnly = isThirdParty(row);
  const set = (i: number, patch: Partial<QuoteAddon>) => onChange(list.map((a, x) => (x === i ? { ...a, ...patch } : a)));

  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>{list.length ? `${list.length} add-on${list.length > 1 ? 's' : ''}` : 'Add'}</Button>
      <Modal open={open} title={`Add-ons: ${row.insurer || 'this company'}`} onCancel={() => setOpen(false)} width={560}
        footer={<Button type="primary" onClick={() => setOpen(false)}>Done</Button>}>
        <p style={{ fontSize: 14, color: '#111827' }}>
          Enter the amounts before GST. They are already inside the OD / TP premium you typed, so the total does not change.
        </p>
        {list.map((a, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <AutoComplete style={{ flex: 1 }} maxLength={40} placeholder="Add-on name" value={a.label}
              options={COMMON.map((value) => ({ value }))} onChange={(v) => set(i, { label: v })} />
            <Select style={{ width: 76 }} value={a.side} options={tpOnly ? [{ value: 'TP' }] : [{ value: 'OD' }, { value: 'TP' }]} onChange={(side) => set(i, { side })} />
            <InputNumber style={{ width: 110 }} min={0} placeholder="₹" value={a.amount || null} onChange={(v) => set(i, { amount: v ?? 0 })} />
            <Button type="text" danger icon={<DeleteOutlined />} aria-label="Remove add-on"
              onClick={() => onChange(list.length > 1 ? list.filter((_, x) => x !== i) : undefined)} />
          </div>
        ))}
        <Button icon={<PlusOutlined />} disabled={list.length >= 15} onClick={() => onChange([...list, { label: '', amount: 0, side: tpOnly ? 'TP' : 'OD' }])}>Add an add-on</Button>
      </Modal>
    </>
  );
}
