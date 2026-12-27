import { calcQuote, MARGIN_MAX, MARGIN_SHARE, NO_SHARE_UP_TO, ourMargin, REFERRAL_CAP_AT, REFERRAL_MAX, REFERRAL_SLAB, REFERRED_MARGIN_SHARE, referralCommission } from '../lib/quotes';
import type { QuoteRow } from '../types';

const th = { padding: '6px 10px', background: '#0f766e', color: '#fff', fontSize: 13, textAlign: 'left' as const };
const td = { padding: '6px 10px', fontSize: 14, borderBottom: '1px solid #e5e7eb' };
const inr = (n?: number) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
/** Every 50 rupees of commission up to where our margin stops growing, then every 500 up to where the referral commission does. */
function slabFor(referred: boolean) {
  const capAt = MARGIN_MAX / (referred ? REFERRED_MARGIN_SHARE : MARGIN_SHARE);
  const rows = Array.from({ length: Math.ceil(capAt / 50) }, (_, i) => (i + 1) * 50);
  if (referred) for (let c = Math.floor(capAt / 500) * 500 + 500; c <= REFERRAL_CAP_AT; c += 500) rows.push(c);
  return { capAt, rows };
}

/** One way of sharing the commission: our own lead, or a customer an Askus Partner referred. */
function Slab({ referred, full }: { referred: boolean; full: boolean }) {
  const { capAt, rows } = slabFor(referred);
  const ours = Math.round((referred ? REFERRED_MARGIN_SHARE : MARGIN_SHARE) * 100);
  const title = referred ? 'With referral (Askus Partner)' : 'Own employee / own lead (no referral)';
  const head = { ...th, ...(full ? { padding: '10px 16px', fontSize: 15 } : {}), position: 'sticky' as const, top: 0 };
  const strong = { ...td, fontWeight: 600 };
  const final = { ...td, fontWeight: 700, color: '#0f766e' };
  return (
    <section style={{ flex: '1 1 420px', minWidth: 0 }}>
      <h4 style={{ margin: '0 0 8px', fontSize: full ? 18 : 15 }}>{title}</h4>
      <div style={{ ...(full ? {} : { maxHeight: 320, overflowY: 'auto' }), background: '#fff', border: '1px solid #e5e7eb' }}>
        <table className="m-fit" aria-label={title} style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={head}>Total commission (after TDS)</th>
              <th style={head}>Askus commission ({ours}%)</th>
              <th style={head}>Customer discount ({100 - ours}%)</th>
              {referred && <><th style={head}>Referral commission</th><th style={head}>Askus final</th></>}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const margin = ourMargin(c, referred);
              const referral = referralCommission(c);
              return (
                <tr key={c}>
                  <td style={td}>{inr(c)}</td><td style={referred ? strong : final}>{inr(margin)}</td><td style={td}>{inr(c - margin)}</td>
                  {referred && <><td style={strong}>{inr(referral)}</td><td style={final}>{inr(margin - referral)}</td></>}
                </tr>
              );
            })}
            <tr>
              <td style={td}>Above {inr(rows[rows.length - 1])}</td><td style={referred ? strong : final}>{inr(MARGIN_MAX)} (capped)</td><td style={td}>The rest</td>
              {referred && <><td style={strong}>{inr(REFERRAL_MAX)} (capped)</td><td style={final}>{inr(MARGIN_MAX - REFERRAL_MAX)}</td></>}
            </tr>
          </tbody>
        </table>
        <div style={{ padding: '6px 10px', fontSize: 12, color: '#475569' }}>
          Up to {inr(NO_SHARE_UP_TO)} there is no customer discount{referred && ' and no referral commission'}. Above that Askus keeps {ours}% of the commission, at most {inr(MARGIN_MAX)} (reached at {inr(capAt)}); the customer gets the rest.
          {referred && <><br />Referral commission, paid out of the Askus commission and never more than it: {REFERRAL_SLAB.map(([upTo, amount]) => `up to ${inr(upTo)}: ${inr(amount)}`).join(', ')}; then ₹100 more for every ₹500, at most {inr(REFERRAL_MAX)}.</>}
        </div>
      </div>
    </section>
  );
}

/** Both ways the commission is shared, side by side where there is room. */
export function SlabTable({ full = false }: { full?: boolean }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 20 }}>
      <Slab referred={false} full={full} />
      <Slab referred full={full} />
    </div>
  );
}

/**
 * What Askus keeps out of each quote's commission, and the slab it follows. Super Admin only: the parent does not
 * render it for anyone else.
 */
export default function AskusCommissionSlab({ rows, referred }: { rows: QuoteRow[]; referred: boolean }) {
  const quotes = rows.filter((r) => r.insurer.trim()).map((r) => ({ r, c: calcQuote(r, referred) })).filter((x) => x.c.commission != null);
    return (
    <div style={{ marginBottom: 14, padding: 14, border: '1px solid #99f6e4', borderRadius: 10, background: '#f0fdfa' }}>
      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>🔒 Askus Commission (visible to Super Admin only)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
        <SlabTable />
        {quotes.length > 0 && (
          <table className="m-fit" style={{ borderCollapse: 'collapse', background: '#fff', minWidth: 330 }}>
            <thead><tr><th style={th}>Insurer</th><th style={th}>Commission</th><th style={th}>Askus commission</th></tr></thead>
            <tbody>
              {quotes.map(({ r, c }, i) => (
                <tr key={i}><td style={td}>{r.insurer}</td><td style={td}>{inr(c.commission)}</td><td style={{ ...td, fontWeight: 700, color: '#0f766e' }}>{inr(c.margin)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
