import { Fragment, useEffect, useRef, useState } from 'react';
import './PremiumIntimationDoc.css';
import { AUTO_TP_ADDON, QUOTE_GST_PERCENT, quotePremium, quoteSections, splitAddons, isPaymentLink, upiLink, type UpiPayee } from '../lib/quotes';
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
  /** A Goods Carrying commercial vehicle: its TP premium carries the lower GST rate (see quotePremium). */
  goodsCarriage?: boolean;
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
function Breakdown({ r, pay, label, paying, onPay, goodsCarriage }: { r: QuoteRow; pay?: PayActionShape | null; label?: (a: PayActionShape) => string; paying?: boolean; onPay?: () => void; goodsCarriage?: boolean }) {
  const p = quotePremium(r, goodsCarriage);
  if (!p) return <div className="ql-note">OD and TP are not entered for this quote yet.</div>;
  // A Third Party policy has no own-damage cover, so that table is left out: by the cover chosen, or when no OD amount was entered at all.
  const thirdPartyOnly = /third\s*party/i.test(r.policyType ?? '') || (!r.odPremium && !splitAddons(r, 'OD').addons.length);
  const odGst = Math.round(((r.odPremium ?? 0) * QUOTE_GST_PERCENT) / 100);
  const gst = { OD: odGst, TP: p.gst - odGst }; // the two sides add up to exactly the GST on the whole premium
  const side = (title: string, key: 'OD' | 'TP') => {
    // What was told apart only for its GST stays inside the premium line.
    const s = splitAddons({ ...r, addons: r.addons?.filter((a) => a.label !== AUTO_TP_ADDON) }, key);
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
          <button type="button" className="ql-paynow" disabled={paying} onClick={onPay}>{pay.busy ? 'Opening payment…' : `🔒 Pay ${inr(pay.amount)} Now`}</button>
          <div className="ql-paynote">Secure payment · UPI, Cards, Net Banking</div>
        </>
      )}
    </>
  );
}

/**
 * The Askus letterhead with every insurer's quotation; each one opens and closes. Customer figures only.
 * The PDF and the picture copy this design (quotation-sheet.ts in askus-api): change both together.
 */
export default function QuotationLetterpad({ data, initialOpen, onPay }: { data: LetterpadData; initialOpen?: number; onPay?: (row: number) => Promise<void> }) {
  const [paying, setPaying] = useState<number | null>(null);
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

  // How this company can be paid, if at all: Askus's online payment first (the customer then pays the discounted amount to Askus),
  // then the company's own link, then the company's UPI address.
  type PayAction = { href?: string; newTab?: boolean; onClick?: () => void; busy?: boolean; upi?: boolean; amount: number };
  const payAction = (r: QuoteRow, i: number): PayAction | null => {
    if (data.paid) return null;
    const amount = r.payable ?? r.policyAmount ?? 0;
    if (data.gateway && onPay && amount > 0) {
      return { amount, busy: paying === i, onClick: () => { if (paying !== null) return; setPaying(i); onPay(i).catch(() => setPaying(null)); } };
    }
    const own = r.paymentLink && isPaymentLink(r.paymentLink) ? r.paymentLink : null;
    const href = own ?? (data.upi && amount > 0 ? upiLink(data.upi, amount, `${data.reference ?? data.vehicleRegNo} ${r.insurer}`) : null);
    return href ? { href, newTab: !!own?.startsWith('https:'), upi: !own, amount } : null;
  };
  const payLabel = (a: PayAction) => (a.busy ? 'Opening payment…' : `🔒 ${a.amount > 0 ? `Pay ${inr(a.amount)} now` : 'Pay now'}${a.upi ? ' by UPI' : ''} →`);
  /** The button shown under a closed company's line. */
  const payButton = (r: QuoteRow, i: number) => {
    const a = payAction(r, i);
    if (!a) return null;
    return <button type="button" className="ql-paynow ql-paynow-sm" disabled={paying !== null} onClick={() => goPay(a)}>{a.busy ? 'Opening payment…' : `🔒 Pay ${inr(a.amount)} Now`}</button>;
  };

  /** Goes on to the payment itself: the company's link or UPI address, or the online gateway. */
  const goPay = (a: PayAction) => {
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

        {quoteSections(data.rows).map((group) => (
          <Fragment key={group.title ?? 'all'}>
            {group.title && <h3 className="ql-group">{group.title}</h3>}
            {group.rows.map(({ r, i }) => {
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
                  {shown && <div className="ql-body"><Breakdown r={r} pay={payAction(r, i)} label={payLabel} paying={paying !== null} onPay={() => { const a = payAction(r, i); if (a) goPay(a); }} goodsCarriage={data.goodsCarriage} /></div>}
                </section>
              );
            })}
          </Fragment>
        ))}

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
    </div>
  );
}
