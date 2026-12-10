import './PremiumIntimationDoc.css';
import type { PremiumIntimationInput, PremiumIntimationLine } from '../types';
import { computePremiumIntimationTotals } from '../lib/premiumIntimation';

const rupee = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const signedRupee = (n: number) => (n < 0 ? `– ${rupee(Math.abs(n))}` : rupee(n));

export interface PremiumIntimationDocProps {
  insuredName: string;
  vehicleRegNo: string;
  policyTypeLabel: string;
  totalIdv?: number | null;
  fuelType?: string | null;
  data: PremiumIntimationInput;
  /** Present to render an editable form-in-place; absent to render a plain read-only copy. */
  onChange?: (data: PremiumIntimationInput) => void;
  /** The customer's copy: the OD/TP line items are left out and only each side's total is shown. */
  customerCopy?: boolean;
}

/** The Askus-branded Premium Intimation card. Doubles as the editor's live preview when `onChange` is given. */
export default function PremiumIntimationDoc({ insuredName, vehicleRegNo, policyTypeLabel, totalIdv, fuelType, data, onChange, customerCopy }: PremiumIntimationDocProps) {
  const editable = !!onChange && !customerCopy;
  const totals = computePremiumIntimationTotals(data);
  const set = <K extends keyof PremiumIntimationInput>(key: K, value: PremiumIntimationInput[K]) => onChange?.({ ...data, [key]: value });

  const rowsEditor = (side: 'odRows' | 'tpRows') => {
    const rows = data[side];
    const update = (i: number, patch: Partial<PremiumIntimationLine>) =>
      set(side, rows.map((r, ri) => (ri === i ? { ...r, ...patch } : r)));
    const add = () => set(side, [...rows, { label: '', amount: 0 }]);
    const remove = (i: number) => set(side, rows.filter((_, ri) => ri !== i));
    return { rows, update, add, remove };
  };

  const od = rowsEditor('odRows');
  const tp = rowsEditor('tpRows');

  const Table = ({ title, side }: { title: string; side: 'odRows' | 'tpRows' }) => {
    const { rows, update, add, remove } = side === 'odRows' ? od : tp;
    const total = side === 'odRows' ? totals.odTotal : totals.tpTotal;
    return (
      <div className="pi-tbl">
        <div className="pi-head">
          {title}
          {editable && <button type="button" className="pi-add" onClick={add} title={`Add a ${title.toLowerCase()} row`}>+</button>}
        </div>
        <table>
          <tbody>
            {!customerCopy && rows.map((r, i) => (
              <tr key={i}>
                <td>
                  {editable ? (
                    <input className="pi-row-input" value={r.label} placeholder="Line item"
                      onChange={(e) => update(i, { label: e.target.value })} />
                  ) : r.label}
                </td>
                <td className="pi-r">
                  {editable ? (
                    <input className="pi-row-input pi-amount" type="number" value={r.amount}
                      onChange={(e) => update(i, { amount: Number(e.target.value) })} />
                  ) : (
                    <span className={r.amount < 0 ? 'pi-neg' : undefined}>{signedRupee(r.amount)}</span>
                  )}
                </td>
                {editable && (
                  <td style={{ width: 20, padding: '8px 4px 8px 0' }}>
                    <button type="button" className="pi-row-remove" onClick={() => remove(i)} title="Remove row">✕</button>
                  </td>
                )}
              </tr>
            ))}
            {!customerCopy && rows.length === 0 && <tr><td colSpan={2} style={{ color: 'var(--muted)', fontStyle: 'italic' }}>No rows yet</td></tr>}
            <tr className="pi-total">
              <td>Total {title.split(' ')[0] === 'OWN' ? 'OD' : 'TP'} Premium</td>
              <td className="pi-r" colSpan={editable ? 2 : 1}>{rupee(total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  const asOnText = `${data.asOnDate || '—'}, for ${data.planYears ?? 1} Yr${(data.planYears ?? 1) > 1 ? 's' : ''}${data.vehicleAgeYears != null ? `, Age: ${data.vehicleAgeYears} Yrs` : ''}`;

  return (
    <div className="pi-card">
      <img className="pi-letterhead" src="/premium-intimation-header.png" alt="Askus Next Global Solutions" />
      <div className="pi-body">
        <div className="pi-plate-row">
          <div className="pi-rule" />
          <div className="pi-plate">
            <div className="pi-rivet" />
            <div className="pi-ind"><span />IND</div>
            <div className="pi-reg">{vehicleRegNo || '—'}</div>
            <div className="pi-rivet" />
          </div>
          <div className="pi-rule" />
        </div>

        <div className="pi-banner-pill"><span>PREMIUM INTIMATION &nbsp;•&nbsp; PRIVATE CAR</span></div>

        <table className="pi-facts">
          <tbody>
            <tr>
              <td className="pi-label">Insured Name</td><td className="pi-value">{insuredName || '—'}</td>
              <td className="pi-label">Quote / Ref No.</td>
              <td className="pi-value">{editable ? <input className="pi-row-input" value={data.quoteRefNo ?? ''} onChange={(e) => set('quoteRefNo', e.target.value)} /> : data.quoteRefNo || 'NA'}</td>
            </tr>
            <tr>
              <td className="pi-label">Zone</td>
              <td className="pi-value">{editable ? <input className="pi-row-input" value={data.zone ?? ''} onChange={(e) => set('zone', e.target.value)} /> : data.zone || '—'}</td>
              <td className="pi-label">Policy Type</td><td className="pi-value">{policyTypeLabel || '—'}</td>
            </tr>
            <tr>
              <td className="pi-label">Capacity / Specs</td>
              <td className="pi-value">{editable ? <input className="pi-row-input" value={data.capacitySpecs ?? ''} onChange={(e) => set('capacitySpecs', e.target.value)} /> : data.capacitySpecs || '—'}</td>
              <td className="pi-label">Total IDV</td><td className="pi-value">{totalIdv ? rupee(totalIdv) : '—'}</td>
            </tr>
            <tr>
              <td className="pi-label">Fuel Type</td><td className="pi-value">{fuelType || '—'}</td>
              <td className="pi-label">As on</td>
              <td className="pi-value">
                {editable ? (
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <input className="pi-row-input" type="date" style={{ width: 118 }} value={data.asOnDate ?? ''} onChange={(e) => set('asOnDate', e.target.value)} />
                    <input className="pi-row-input" type="number" min={1} max={5} style={{ width: 36 }} value={data.planYears ?? 1} onChange={(e) => set('planYears', Number(e.target.value))} title="Plan years" />
                    <span style={{ fontSize: 11 }}>Yr</span>
                    <input className="pi-row-input" type="number" min={0} max={50} style={{ width: 40 }} value={data.vehicleAgeYears ?? ''} placeholder="Age" onChange={(e) => set('vehicleAgeYears', e.target.value ? Number(e.target.value) : undefined)} />
                  </div>
                ) : asOnText}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="pi-notice">
          <span>⚠ THIS IS A QUOTATION ONLY, NOT A POLICY CERTIFICATE</span>
          <span>
            📞 Intermediary:{' '}
            {editable ? <input className="pi-row-input" style={{ width: 90, display: 'inline-block' }} value={data.intermediary ?? ''} onChange={(e) => set('intermediary', e.target.value)} /> : data.intermediary || '—'}
          </span>
        </div>

        <div className="pi-tables">
          <Table title="OWN DAMAGE (OD)" side="odRows" />
          <Table title="THIRD PARTY (TP)" side="tpRows" />
        </div>

        <div className="pi-net-row">
          <div>Net Premium (OD + TP) : <b>{rupee(totals.netPremium)}</b></div>
          <div className="pi-divider" />
          <div>
            GST @ {editable ? (
              <input className="pi-gst-input" type="number" min={0} max={100} value={data.gstPercent} onChange={(e) => set('gstPercent', Number(e.target.value))} />
            ) : data.gstPercent}% : <b>{rupee(totals.gstAmount)}</b>
          </div>
        </div>

        <div className="pi-payable">
          <div className="pi-lbl">Total Premium Payable (Incl. GST)</div>
          <div className="pi-amt">{rupee(totals.totalPayable)}</div>
        </div>

        <div className="pi-disclaimer">
          Disclaimer: This is indicative premium intimation only; not a contract and creates no liability.<br />
          In any dispute, only the official Policy Wordings shall strictly prevail.
        </div>
      </div>
      <img className="pi-letterhead" src="/premium-intimation-footer.png" alt="Askus contact details" />
    </div>
  );
}
