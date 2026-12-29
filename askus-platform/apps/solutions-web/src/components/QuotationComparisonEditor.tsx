import { useRef, useState } from 'react';
import { saveOver } from '../lib/saveOver';
import { AutoComplete, Button, Checkbox, Input, InputNumber, Modal, Popover, Select, Tooltip, message } from 'antd';
import { DeleteOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/mockApi';
import { COVERS } from './InsuranceCoverFields';
import { insurerOptions } from '../lib/insurers';
import { bookedViaPatch, BOOKED_VIA_OPTIONS, calcQuote, changeCover, filledAddons, hidesField, isAutoQuote, isBlankQuote, isPaymentLink, isThirdParty, marginProblem, quoteKey, splitAddons, toCurrentRow, tpAddonsTooHigh } from '../lib/quotes';
import { useAppSelector } from '../store';
import type { QuoteAddon, QuoteRow, QuotationComparisonData, Ticket } from '../types';

/** Blank rows a new comparison starts with, for convenience; any number of insurers (one or more) can be saved. */
const STARTING_ROWS = 4;
const MAX_QUOTES = 15;
const DEFAULT_COVER = 'Zero Depreciation';
/** The usual cover comes first in the list. */
const QUOTE_COVERS = [...COVERS].sort((a, b) => Number(b.value === DEFAULT_COVER) - Number(a.value === DEFAULT_COVER));

const blankRow = (noOffer: boolean): QuoteRow => ({ insurer: '', policyType: DEFAULT_COVER, ...(noOffer ? { noOffer } : {}) });

const companyKey = (r: QuoteRow) => r.insurer.trim().toLowerCase();

type NumKey = 'idv' | 'basicOd' | 'odPremium' | 'odDiscount' | 'tpPremium' | 'policyAmount' | 'odCommissionPct' | 'tpCommissionPct' | 'activityPoints' | 'tds' | 'commission' | 'margin' | 'offer' | 'payable';
type TextKey = 'insurer' | 'gridPoints' | 'partner' | 'policyType';

/** `auto` columns are worked out from the others (see calcQuote) and are not typed in. */
const ALL_COLUMNS: { title: string; key: NumKey | TextKey; num?: boolean; pct?: boolean; auto?: boolean; width: number; placeholder?: string }[] = [
  { title: 'Insurer', key: 'insurer', width: 230, placeholder: 'Select insurer' },
  { title: 'Grid Points', key: 'gridPoints', width: 90 },
  { title: 'Booked Via', key: 'partner', width: 190 },
  { title: 'Cover Type', key: 'policyType', width: 140, placeholder: 'Comprehensive' },
  { title: 'IDV (₹)', key: 'idv', num: true, width: 130 },
  { title: 'Basic OD (₹)', key: 'basicOd', num: true, width: 105 },
  { title: 'OD Discount (%)', key: 'odDiscount', num: true, pct: true, width: 80 },
  { title: 'OD Premium (₹)', key: 'odPremium', num: true, width: 100 },
  { title: 'TP Premium (₹)', key: 'tpPremium', num: true, width: 100 },
  { title: 'Total Premium (₹)', key: 'policyAmount', num: true, auto: true, width: 115 },
  { title: 'OD Comm. (%)', key: 'odCommissionPct', num: true, pct: true, width: 80 },
  { title: 'TP Comm. (%)', key: 'tpCommissionPct', num: true, pct: true, width: 80 },
  { title: 'Activity Points (1 = ₹10)', key: 'activityPoints', num: true, width: 110 },
  { title: 'TDS (₹)', key: 'tds', num: true, auto: true, width: 80 },
  { title: 'Total Commission (₹) after TDS', key: 'commission', num: true, auto: true, width: 120 },
  { title: 'Our Margin (₹)', key: 'margin', num: true, auto: true, width: 100 },
  { title: 'Customer Discount (₹)', key: 'offer', num: true, auto: true, width: 185 },
  { title: 'Customer Pays (₹)', key: 'payable', num: true, auto: true, width: 115 },
];
/** Our own margin is the Super Admin's to see; everyone else gets the table without that column. */
const columnsFor = (superAdmin: boolean) => (superAdmin ? ALL_COLUMNS : ALL_COLUMNS.filter((c) => c.key !== 'margin'));
const inr = (n?: number) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

/** The usual covers an insurer adds to a goods vehicle's basic TP; any other name can be typed. */
const TP_ADDONS = ['LL to Paid Driver', 'NFPP Liability', 'PA Owner Driver'];

/** The add-ons inside a Goods Carrying vehicle's TP premium, added only when the quote has them: they carry 18% GST, the basic TP 5%. */
function TpAddons({ r, name, onChange }: { r: QuoteRow; name: string; onChange: (addons?: QuoteAddon[]) => void }) {
  const { addons, basic } = splitAddons(r, 'TP');
  const sum = addons.reduce((s, a) => s + a.amount, 0);
  const tooHigh = tpAddonsTooHigh(r);
  const change = (next: QuoteAddon[]) => onChange(next.length ? next : undefined);
  const patch = (i: number, p: Partial<QuoteAddon>) => change(addons.map((a, ai) => (ai === i ? { ...a, ...p } : a)));
  const add = () => change([...addons, { label: TP_ADDONS.find((l) => !addons.some((a) => a.label === l)) ?? '', amount: 0, side: 'TP' }]);
  return (
    <Popover trigger="click" placement="bottom" title="Add-ons included in the TP premium" onOpenChange={(open) => { if (open && !addons.length) add(); }}
      content={(
        <div style={{ width: 300 }}>
          {addons.map((a, i) => (
            <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <AutoComplete size="small" style={{ flex: 1, minWidth: 0 }} aria-label={`Add-on ${i + 1} name`} placeholder="Add-on" maxLength={40}
                options={TP_ADDONS.map((value) => ({ value }))} value={a.label} onChange={(v) => patch(i, { label: v ?? '' })} />
              <InputNumber size="small" min={0} style={{ width: 90 }} aria-label={`Add-on ${i + 1} amount`} placeholder="₹" value={a.amount || null} onChange={(v) => patch(i, { amount: v ?? 0 })} />
              <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`Remove add-on ${i + 1}`} onClick={() => change(addons.filter((_, ai) => ai !== i))} />
            </div>
          ))}
          <Button size="small" icon={<PlusOutlined />} disabled={addons.length >= 10} onClick={add}>Add</Button>
          <div style={{ marginTop: 8, fontSize: 12, color: tooHigh ? '#b91c1c' : '#475569' }}>
            {tooHigh ? 'The add-ons are more than the TP premium.' : `Basic TP ${inr(basic)} at 5% GST, add-ons ${inr(sum)} at 18%.`}
          </div>
        </div>
      )}>
      <Button size="small" type="link" danger={tooHigh} style={{ padding: 0, fontSize: 12 }} aria-label={`TP add-ons ${name}`}>
        {sum ? `Add-ons ${inr(sum)}` : '+ Add-ons'}
      </Button>
    </Popover>
  );
}

/**
 * Askus's own comparison of the quotes gathered for this vehicle: one row per insurance company, with the
 * commission, our margin and the discount passed on to the customer. For staff only; it is never sent to the customer.
 */
export default function QuotationComparisonEditor({ ticket, onSaved }: { ticket: Ticket; onSaved: () => void }) {
  const superAdmin = useAppSelector((s) => s.auth.user?.role) === 'SuperAdmin';
  const saved = ticket.quotationComparison;
  // Referred by an Askus Partner: the commission is shared differently (see ourMargin).
  const referred = !!ticket.referredById || !!(ticket.newPolicy?.isReferral && ticket.newPolicy.referralPartnerId);
  // A Goods Carrying commercial vehicle's TP premium is taxed at the lower GST rate (see quotePremium).
  const goodsCarriage = ticket.insuranceDetails?.vehicleUsage === 'Goods Carrying';
  const [data, setData] = useState<QuotationComparisonData>(() => {
    const rows = (saved?.rows ?? []).map((r) => toCurrentRow(r, goodsCarriage));
    return {
      quoteDate: saved?.quoteDate ?? dayjs().format('DD-MM-YYYY'),
      ccGvw: saved?.ccGvw ?? '',
      rows: rows.length ? rows : Array.from({ length: STARTING_ROWS }, () => blankRow(false)),
    };
  });
  // One choice for the whole quotation, kept on every row; rows added later follow it.
  const [giveOffer, setGiveOffer] = useState(() => !(saved?.rows.length && saved.rows.every((r) => r.noOffer)));
  const emptyRow = (): QuoteRow => blankRow(!giveOffer);
  const toggleOffer = (on: boolean) => {
    setGiveOffer(on);
    setData((d) => ({ ...d, rows: d.rows.map((r) => ({
      ...r,
      noOffer: on ? undefined : true,
      // An older, hand-typed quote cannot work its discount out again, so keep it for when the offer is switched back on.
      customOffer: r.customOffer ?? (isAutoQuote(r) ? undefined : r.offer || undefined),
    })) }));
  };
  // Third Party quotes have a sheet of their own, without the own-damage columns; every other cover is a package policy.
  const thirdParty = data.rows.some(isThirdParty);
  const packagePolicy = data.rows.some((r) => !isThirdParty(r));
  const [loading, setLoading] = useState(false);
  // The quotations this screen started from: another person's since then are not replaced without asking.
  const base = useRef<QuotationComparisonData | object>(saved ?? {});
  const save = async (id: string, input: QuotationComparisonData) => {
    setLoading(true);
    try {
      const r = await saveOver((overwrite) => api.saveQuotationComparison(id, { ...input, was: base.current, ...(overwrite ? { overwrite } : {}) }));
      if (r?.data) base.current = r.data;
      return r;
    } finally { setLoading(false); }
  };

  // Once the last of OD / TP / commission % is cleared, the figures worked out from them go too.
  const setRow = (i: number, patch: Partial<QuoteRow>) =>
    setData((d) => ({ ...d, rows: d.rows.map((r, ri) => {
      if (ri !== i) return r;
      const next = { ...r, ...patch };
      return isAutoQuote(r) && !isAutoQuote(next)
        ? { ...next, policyAmount: undefined, tdsPct: undefined, tds: undefined, commission: undefined, offer: undefined, payable: undefined }
        : next;
    }) }));
  const setCover = (i: number, cover?: string) => setData((d) => ({ ...d, rows: changeCover(d.rows, i, cover) }));
  const addRow = (policyType: string) => setData((d) => ({ ...d, rows: [...d.rows, { ...emptyRow(), policyType }] }));
  const togglePackage = (on: boolean) => {
    if (on) {
      setData((d) => ({ ...d, rows: [...d.rows, ...Array.from({ length: Math.min(STARTING_ROWS, MAX_QUOTES - d.rows.length) }, emptyRow)] }));
      return;
    }
    const remove = () => setData((d) => ({ ...d, rows: d.rows.filter(isThirdParty) }));
    if (data.rows.every((r) => isThirdParty(r) || isBlankQuote(r))) { remove(); return; }
    Modal.confirm({ title: 'Remove the package policy quotes?', content: 'What was entered in that sheet will be cleared.', okText: 'Remove', okButtonProps: { danger: true }, onOk: remove });
  };
  const removeRow = (i: number) => setData((d) => ({ ...d, rows: d.rows.filter((_, ri) => ri !== i) }));

  const filled = data.rows.filter((r) => r.insurer.trim());
  const marginIssue = filled.map((r) => ({ r, problem: marginProblem(r) })).find((x) => x.problem);
  const companies = new Set(filled.map(companyKey)).size;
  const duplicate = new Set(filled.map(quoteKey)).size < filled.length;

  const [showMissing, setShowMissing] = useState(false);
  const handleSave = async () => {
    if (!data.ccGvw?.trim()) { setShowMissing(true); message.error('Enter the SC/CC/GVW.'); return; }
    if (duplicate) { message.error('The same insurance company is entered twice with the same Booked Via. Choose a different Booked Via for one of them.'); return; }
    if (companies < 1) { message.error('Add at least one insurance company.'); return; }
    if (marginIssue) { message.error(`${marginIssue.r.insurer}: ${marginIssue.problem}.`); return; }
    const badAddons = goodsCarriage && filled.find(tpAddonsTooHigh);
    if (badAddons) { message.error(`${badAddons.insurer}: the TP add-ons are more than the TP premium.`); return; }
    const rows = filled.map((row) => calcQuote({ ...row, addons: filledAddons(row), insurer: row.insurer.trim(), paymentLink: row.paymentLink?.trim() || undefined }, referred, goodsCarriage));
    const badLink = rows.find((row) => row.paymentLink && !isPaymentLink(row.paymentLink));
    if (badLink) { message.error(`${badLink.insurer}: the payment link must start with https:// or upi://pay.`); return; }
    let r;
    try {
      r = await save(ticket.id, { quoteDate: data.quoteDate, ccGvw: data.ccGvw, rows });
    } catch (e) {
      message.error(`Could not save the quotations: ${e instanceof Error ? e.message : 'unknown error'}`, 8);
      return;
    }
    message.success(`${filled.length} quotations saved`);
    onSaved();
  };

  const cell = { padding: 4, borderBottom: '1px solid #e5e7eb', verticalAlign: 'top' as const };
  const head = { ...cell, padding: '8px 6px', background: '#0f766e', color: '#fff', fontSize: 13, fontWeight: 600, textAlign: 'left' as const, lineHeight: 1.25, verticalAlign: 'middle' as const };

  const sheet = (tp: boolean) => {
    const title = tp ? 'Third Party' : 'Package policy (OD + TP)';
    const rows = data.rows.map((r, i) => ({ r, i })).filter(({ r }) => isThirdParty(r) === tp);
    // A column no row of this sheet needs is left out altogether.
    const COLUMNS = columnsFor(superAdmin).filter((c) => !rows.every(({ r }) => hidesField(r, c.key)));
    return (
      <div>
        {thirdParty && <div style={{ marginBottom: 8, fontSize: 15, fontWeight: 700 }}>{title}</div>}
        <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 8 }}>
          <table className="m-cards m-form" aria-label={title} style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: '100%', minWidth: COLUMNS.reduce((s, c) => s + c.width, 284) }}>
            <thead>
              <tr>
                <th style={{ ...head, width: 28 }}>#</th>
                {COLUMNS.map((c) => <th key={c.key} style={{ ...head, width: c.width }}>{c.title}</th>)}
                <th style={{ ...head, width: 220 }}>Payment Link</th>
                <th style={{ ...head, width: 36 }} />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ r, i }, n) => { const calc = calcQuote(r, referred, goodsCarriage); const badMargin = !!r.insurer.trim() && !!marginProblem(r); return (
                <tr key={i} style={{ background: n % 2 ? '#f8fafc' : '#fff' }}>
                  <td style={{ ...cell, padding: '9px 6px', fontSize: 14, color: '#111827' }}>{n + 1}</td>
                  {COLUMNS.map((c) => (
                    <td key={c.key} style={{ ...cell, background: c.auto || (c.key === 'odPremium' && r.basicOd != null) ? '#f1f5f9' : undefined }}>
                      {hidesField(r, c.key) ? null : c.key === 'offer' && giveOffer ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <InputNumber size="small" min={0} precision={0} style={{ flex: 1, minWidth: 0 }} aria-label={`Customer discount ${r.insurer || n + 1}`}
                            status={badMargin ? 'error' : undefined} title={badMargin ? marginProblem(r) ?? undefined : undefined}
                            placeholder={calc.offer != null ? String(calc.offer) : undefined}
                            value={r.customOffer ?? null}
                            onChange={(v) => setRow(i, { customOffer: v ?? undefined })} />
                          <span style={{ flex: 'none', whiteSpace: 'nowrap', fontSize: 12, color: badMargin ? '#b91c1c' : '#475569' }}
                            title={!badMargin && r.customOffer != null ? 'Clear the amount to go back to the automatic one' : undefined}>
                            {badMargin ? 'Too high' : r.customOffer != null ? 'Edited' : calc.offer != null ? `Auto ${inr(calc.offer)}` : null}
                          </span>
                        </div>
                      ) : c.auto || (c.key === 'odPremium' && r.basicOd != null) ? (
                        <div style={{ padding: '3px 6px', fontSize: 15, fontWeight: 600, color: c.key === 'payable' ? '#166534' : undefined }}>
                          {inr(calc[c.key as NumKey])}
                        </div>
                      ) : c.key === 'policyType' ? (
                        <Select size="small" style={{ width: '100%' }} allowClear={!tp} placeholder="Select" popupMatchSelectWidth={false}
                          value={r.policyType || undefined}
                          options={QUOTE_COVERS}
                          optionLabelProp="value"
                          onChange={(v) => setCover(i, v ?? undefined)} />
                      ) : c.key === 'insurer' ? (
                        // The same insurer list the rest of the app uses; an older saved name outside it still shows as it is.
                        <Select size="small" showSearch allowClear style={{ width: '100%' }} placeholder={c.placeholder} popupMatchSelectWidth={false}
                          value={r.insurer || undefined} options={insurerOptions()}
                          onChange={(v) => setRow(i, { insurer: v ?? '' })} />
                      ) : c.key === 'partner' ? (
                        <AutoComplete size="small" style={{ width: '100%' }} popupMatchSelectWidth={false} options={BOOKED_VIA_OPTIONS.map((value) => ({ value }))}
                          value={r.partner ?? ''} placeholder="Own Portal"
                          onChange={(v) => setRow(i, bookedViaPatch(r, v ?? ''))} />
                      ) : c.num ? (
                        <InputNumber size="small" min={0} max={c.pct ? 100 : undefined} style={{ width: '100%' }}
                          status={c.key === 'margin' && badMargin ? 'error' : undefined}
                          title={c.key === 'margin' && badMargin ? marginProblem(r) ?? undefined : undefined}
                          value={r[c.key as NumKey] ?? null}
                          onChange={(v) => setRow(i, { [c.key]: v ?? undefined } as Partial<QuoteRow>)} />
                      ) : (
                        <Input size="small" maxLength={40} placeholder={c.placeholder}
                          value={(r[c.key as TextKey] as string | undefined) ?? ''}
                          onChange={(e) => setRow(i, { [c.key]: e.target.value } as Partial<QuoteRow>)} />
                      )}
                      {c.key === 'tpPremium' && goodsCarriage && <TpAddons r={r} name={r.insurer || String(n + 1)} onChange={(addons) => setRow(i, { addons })} />}
                    </td>
                  ))}
                  <td style={{ ...cell, minWidth: 220 }}>
                    <Input size="small" maxLength={500} placeholder="https:// or upi://pay link" value={r.paymentLink ?? ''}
                      status={r.paymentLink && !isPaymentLink(r.paymentLink.trim()) ? 'error' : undefined}
                      onChange={(e) => setRow(i, { paymentLink: e.target.value })} />
                  </td>
                  <td style={cell}>
                    <Tooltip title={rows.length <= 1 ? 'At least one row' : 'Remove row'}>
                      <Button size="small" type="text" danger icon={<DeleteOutlined />}
                        disabled={rows.length <= 1} onClick={() => removeRow(i)} />
                    </Tooltip>
                  </td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
        <Button style={{ marginTop: 10 }} icon={<PlusOutlined />} disabled={data.rows.length >= MAX_QUOTES} onClick={() => addRow(tp ? 'Third Party' : DEFAULT_COVER)}>
          Add insurance company
        </Button>
      </div>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: companies >= 1 && !duplicate ? '#166534' : '#b91c1c' }}>
          {duplicate ? 'The same insurance company is entered twice with the same Booked Via' : `${companies} insurance compan${companies === 1 ? 'y' : 'ies'}`}
        </span>
        <div style={{ flex: 1 }} />
        <label style={{ fontSize: 14 }}>Date <Input size="small" style={{ width: 110 }} value={data.quoteDate} onChange={(e) => setData({ ...data, quoteDate: e.target.value })} /></label>
        <label style={{ fontSize: 14 }}><span style={{ color: '#dc2626' }}>* </span>SC/CC/GVW <Input size="small" style={{ width: 100 }} status={showMissing && !data.ccGvw?.trim() ? 'error' : undefined} value={data.ccGvw} onChange={(e) => setData({ ...data, ccGvw: e.target.value })} /></label>
        <Button type="primary" icon={<SaveOutlined />} loading={loading} onClick={handleSave}>Save quotations</Button>
      </div>

      <div style={{ marginBottom: 12 }}>
        <Checkbox style={{ fontWeight: 600 }} checked={giveOffer} onChange={(e) => toggleOffer(e.target.checked)}>
          Give cashback offer to customer
        </Checkbox>
        <div style={{ fontSize: 13, color: '#475569', marginLeft: 24 }}>
          {giveOffer ? 'To change an amount, type it under Customer Discount.' : 'No discount is shown to the customer; they pay the total premium.'}
        </div>
      </div>

      {thirdParty && sheet(true)}
      {thirdParty && (
        <Checkbox style={{ margin: '16px 0', fontWeight: 600 }} checked={packagePolicy} disabled={!packagePolicy && data.rows.length >= MAX_QUOTES}
          onChange={(e) => togglePackage(e.target.checked)}>
          Package policy (OD + TP) quotes also
        </Checkbox>
      )}
      {packagePolicy && sheet(false)}
    </div>
  );
}
