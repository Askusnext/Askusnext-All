import { useEffect, useRef, useState } from 'react';
import './PremiumIntimationDoc.css';
import { QUOTE_GST_PERCENT, quotePremium, splitAddons, isPaymentLink, upiLink, type UpiPayee } from '../lib/quotes';
import type { QuoteRow } from '../types';

const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
const day = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');

export interface LetterpadData {
  customerName: string;
  vehicleRegNo: string;
  makeModel?: string | null;
  fuelType?: string | null;
  expiryDate?: string | null;
  registrationDate?: string | null;
  quoteDate?: string | null;
  ccGvw?: string | null;
  rows: QuoteRow[];
  /** Present on the customer's page once Askus's UPI address is set up. */
  upi?: UpiPayee | null;
  reference?: string | null;
  /** Online payment through Askus's gateway is available. */
  gateway?: boolean;
  /** Already paid: no more Pay buttons. */
  paid?: boolean;
}

/** What tapping Pay does: open a link, or start the online payment. */
interface PayActionShape { href?: string; newTab?: boolean; onClick?: () => void; busy?: boolean; upi?: boolean; amount: number }

/** One insurer's OD and TP with their add-ons, then the totals. */
function Breakdown({ r, pay, label, paying, onPay }: { r: QuoteRow; pay?: PayActionShape | null; label?: (a: PayActionShape) => string; paying?: boolean; onPay?: () => void }) {
  const p = quotePremium(r);
  if (!p) return <div className="ql-note">OD and TP are not entered for this quote yet.</div>;
  // A Third Party policy has no own-damage cover, so that table is left out: by the cover chosen, or when no OD amount was entered at all.
  const thirdPartyOnly = /third\s*party/i.test(r.policyType ?? '') || (!r.odPremium && !splitAddons(r, 'OD').addons.length);
  const odGst = Math.round(((r.odPremium ?? 0) * QUOTE_GST_PERCENT) / 100);
  const gst = { OD: odGst, TP: p.gst - odGst }; // the two sides add up to exactly the GST on the whole premium
  const side = (title: string, key: 'OD' | 'TP') => {
    const s = splitAddons(r, key);
    const line = (label: string, value: number, i?: number) => (
      <tr key={`${label}${i ?? ''}`}><td>{label}</td><td className="pi-r">{inr(value)}</td></tr>
    );
    return (
      <div className="pi-tbl">
        <div className="pi-head">{title}</div>
        <table>
          <tbody>
            {line(`${key} premium`, s.basic)}
            {s.addons.map((a, i) => line(a.label, a.amount, i))}
            {line(`GST @ ${QUOTE_GST_PERCENT}%`, gst[key])}
            <tr className="pi-total"><td>Total {key}</td><td className="pi-r">{inr(s.total + gst[key])}</td></tr>
          </tbody>
        </table>
      </div>
    );
  };
  return (
    <>
      <div className={`pi-tables${thirdPartyOnly ? ' pi-one' : ''}`}>
        {!thirdPartyOnly && side('OWN DAMAGE (OD)', 'OD')}
        {side('THIRD PARTY (TP)', 'TP')}
      </div>
      <div className="ql-totals">
        <div><span>Total premium (incl. GST)</span><b>{inr(r.policyAmount ?? p.total)}</b></div>
        {!!r.offer && <div><span>Discount</span><b className="pi-neg">– {inr(r.offer)}</b></div>}
        <div className="ql-pay"><span>You pay</span><b>{inr(r.payable ?? r.policyAmount ?? p.total)}</b></div>
      </div>
      {pay && label && (
        <>
          <button type="button" className="ql-paybtn ql-paybig" disabled={paying} onClick={onPay}>{label(pay)}</button>
          <div className="ql-payhint">Tap the green button to go to the secure payment page and pay for this policy.</div>
        </>
      )}
    </>
  );
}

/** The Askus letterhead with every insurer's quotation; each one opens and closes. Customer figures only. */
export default function QuotationLetterpad({ data, initialOpen, onPay }: { data: LetterpadData; initialOpen?: number; onPay?: (row: number) => Promise<void> }) {
  const [paying, setPaying] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [open, setOpen] = useState<Set<number>>(() => new Set(initialOpen != null && data.rows[initialOpen] ? [initialOpen] : []));
  // Bring the tapped company into view once, not again on every later tap.
  const wanted = useRef<HTMLElement>(null);
  useEffect(() => { wanted.current?.scrollIntoView?.({ block: 'start' }); }, []);
  const allOpen = open.size === data.rows.length;
  const toggle = (i: number) => setOpen((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; });

  // What every insurer shares is stated once at the top; what differs is shown on each insurer's own line.
  const same = <T,>(v: (r: QuoteRow) => T) => {
    const vals = data.rows.map(v);
    return vals.every((x) => x === vals[0]) ? vals[0] : undefined;
  };
  const cover = same((r) => r.policyType?.trim() || undefined);
  const idv = same((r) => r.idv);

  const facts: [string, string][] = [
    ['Insured Name', data.customerName || '—'],
    ['Make / Model', data.makeModel || '—'],
    ['Policy Type', cover ?? 'See each company'],
    ['IDV', idv != null ? inr(idv) : 'See each company'],
    ['Fuel Type', data.fuelType || '—'],
    ['SC / CC / GVW', data.ccGvw || '—'],
    ['Previous Expiry', day(data.expiryDate)],
    ['Quote Date', data.quoteDate || '—'],
  ];

  // How this company can be paid, if at all: its own link first, then the gateway, then the company's UPI address.
  type PayAction = { href?: string; newTab?: boolean; onClick?: () => void; busy?: boolean; upi?: boolean; amount: number };
  const payAction = (r: QuoteRow, i: number): PayAction | null => {
    if (data.paid) return null;
    const amount = r.payable ?? r.policyAmount ?? 0;
    const own = r.paymentLink && isPaymentLink(r.paymentLink) ? r.paymentLink : null;
    if (!own && data.gateway && onPay && amount > 0) {
      return { amount, busy: paying === i, onClick: () => { if (paying !== null) return; setPaying(i); onPay(i).catch(() => setPaying(null)); } };
    }
    const href = own ?? (data.upi && amount > 0 ? upiLink(data.upi, amount, `${data.reference ?? data.vehicleRegNo} ${r.insurer}`) : null);
    return href ? { href, newTab: !!own?.startsWith('https:'), upi: !own, amount } : null;
  };
  const payLabel = (a: PayAction) => (a.busy ? 'Opening payment…' : `🔒 ${a.amount > 0 ? `Pay ${inr(a.amount)} now` : 'Pay now'}${a.upi ? ' by UPI' : ''} →`);
  /** The button shown under a closed company's line. */
  const payButton = (r: QuoteRow, i: number) => {
    const a = payAction(r, i);
    if (!a) return null;
    return <button type="button" className="ql-paybtn" disabled={paying !== null} onClick={() => setConfirm(i)}>{payLabel(a)}</button>;
  };

  /** Goes on to the payment itself: the company's link or UPI address, or the online gateway. */
  const goPay = (a: PayAction) => {
    setConfirm(null);
    if (a.href) { if (a.newTab) window.open(a.href, '_blank', 'noopener'); else window.location.href = a.href; }
    else a.onClick?.();
  };

  return (
    <div className="pi-card">
      <img className="pi-letterhead" src="/premium-intimation-header.png" alt="Askus Next Global Solutions" />
      <div className="pi-body">
        <div className="pi-plate-row">
          <div className="pi-rule" />
          <div className="pi-plate">
            <div className="pi-rivet" />
            <div className="pi-ind"><span />IND</div>
            <div className="pi-reg">{data.vehicleRegNo || '—'}</div>
            <div className="pi-rivet" />
          </div>
          <div className="pi-rule" />
        </div>

        <div className="pi-banner-pill"><span>MOTOR INSURANCE QUOTATION</span></div>

        <dl className="ql-facts">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>

        <div className="ql-bar">
          <span>{data.rows.length} quotation{data.rows.length === 1 ? '' : 's'}. Tap a company to see the details.</span>
          <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(data.rows.map((_, i) => i)))}>
            {allOpen ? 'Close all' : 'Open all'}
          </button>
        </div>

        {data.rows.map((r, i) => {
          const shown = open.has(i);
          const extra = [cover ? null : r.policyType, idv != null || r.idv == null ? null : `IDV ${inr(r.idv)}`].filter(Boolean).join(' • ');
          return (
            <section key={`${r.insurer}${i}`} ref={i === initialOpen ? wanted : undefined} className={`ql-item${shown ? ' is-open' : ''}`}>
              <button type="button" className="ql-head" aria-expanded={shown} onClick={() => toggle(i)}>
                <span className="ql-sign" aria-hidden>{shown ? '−' : '+'}</span>
                <span className="ql-name">{r.insurer}{extra && <small>{extra}</small>}</span>
                <span className="ql-figures">
                  {r.policyAmount != null && <span><small>Total premium (incl. GST)</small>{inr(r.policyAmount)}</span>}
                  {!!r.offer && <span className="ql-off"><small>Discount</small>– {inr(r.offer)}</span>}
                  <span className="ql-price"><small>You pay</small>{inr(r.payable ?? r.policyAmount)}</span>
                </span>
              </button>
              {!shown && payButton(r, i)}
              {shown && <div className="ql-body"><Breakdown r={r} pay={payAction(r, i)} label={payLabel} paying={paying !== null} onPay={() => setConfirm(i)} /></div>}
            </section>
          );
        })}

        {data.upi && (
          <div className="ql-upi">
            On a computer, pay from your phone to UPI ID <b>{data.upi.id}</b> ({data.upi.name}).
          </div>
        )}

        <div className="pi-disclaimer">
          This is a quotation only, not a policy certificate. Final premium and terms are as per the insurer at the time of issue.
        </div>
      </div>
      <img className="pi-letterhead" src="/premium-intimation-footer.png" alt="Askus contact details" />
      {confirm !== null && data.rows[confirm] && (() => {
        const r = data.rows[confirm];
        const a = payAction(r, confirm);
        if (!a) return null;
        const total = r.policyAmount ?? quotePremium(r)?.total;
        return (
          <div className="ql-confirm" role="dialog" aria-modal="true" onClick={() => setConfirm(null)}>
            <div className="ql-confirm-box" onClick={(e) => e.stopPropagation()}>
              <div className="ql-confirm-title">{r.insurer}</div>
              {total != null && <div className="ql-confirm-row"><span>Total premium (incl. GST)</span><b>{inr(total)}</b></div>}
              {!!r.offer && <div className="ql-confirm-row ql-confirm-gain"><span>Your cashback / discount</span><b>– {inr(r.offer)}</b></div>}
              <div className="ql-confirm-row ql-confirm-pay"><span>You pay</span><b>{inr(a.amount)}</b></div>
              <button type="button" className="ql-paybtn ql-paybig" onClick={() => goPay(a)}>{a.upi ? 'Continue to UPI payment →' : 'Continue to payment →'}</button>
              <button type="button" className="ql-confirm-cancel" onClick={() => setConfirm(null)}>Not now</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
