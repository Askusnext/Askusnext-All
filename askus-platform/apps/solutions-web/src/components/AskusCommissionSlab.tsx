import { calcQuote, MARGIN_BASE, MARGIN_MAX, MARGIN_SHARE, ourMargin } from '../lib/quotes';
import type { QuoteRow } from '../types';

const th = { padding: '6px 10px', background: '#0f766e', color: '#fff', fontSize: 13, textAlign: 'left' as const };
const td = { padding: '6px 10px', fontSize: 14, borderBottom: '1px solid #e5e7eb' };
const inr = (n?: number) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
/** The total commission at which our margin reaches its cap. */
const CAP_AT = MARGIN_BASE + (MARGIN_MAX - MARGIN_BASE) / MARGIN_SHARE;
/** Every 50 rupees of commission, from 50 up to the first step past the cap. */
const SLAB_END = Math.ceil(CAP_AT / 50) * 50;
const SLAB = Array.from({ length: SLAB_END / 50 }, (_, i) => (i + 1) * 50);

/** The slab: one line for every 50 rupees of commission, up to where our margin stops growing. */
export function SlabTable({ full = false }: { full?: boolean }) {
  return (
    <>
        {/* The slab, one line for every 50 rupees of commission, up to where our margin stops growing. */}
        <div style={{ ...(full ? { width: '100%' } : { maxHeight: 320, overflowY: 'auto' }), background: '#fff', border: '1px solid #e5e7eb' }}>
          <table style={{ borderCollapse: 'collapse', minWidth: 330, ...(full ? { width: '100%' } : {}) }}>
            <thead>
              <tr>
                <th style={{ ...th, ...(full ? { padding: '10px 16px', fontSize: 15 } : {}), position: 'sticky', top: 0 }}>Total commission (after TDS)</th>
                <th style={{ ...th, ...(full ? { padding: '10px 16px', fontSize: 15 } : {}), position: 'sticky', top: 0 }}>Askus commission</th>
                <th style={{ ...th, ...(full ? { padding: '10px 16px', fontSize: 15 } : {}), position: 'sticky', top: 0 }}>Customer discount</th>
              </tr>
            </thead>
            <tbody>
              {SLAB.map((c) => (
                <tr key={c}><td style={td}>{inr(c)}</td><td style={{ ...td, fontWeight: 600 }}>{inr(ourMargin(c))}</td><td style={td}>{inr(c - ourMargin(c))}</td></tr>
              ))}
              <tr><td style={td}>Above {inr(SLAB_END)}</td><td style={{ ...td, fontWeight: 600 }}>{inr(MARGIN_MAX)} (capped)</td><td style={td}>The rest</td></tr>
            </tbody>
          </table>
          <div style={{ padding: '6px 10px', fontSize: 12, color: '#475569' }}>Under {inr(MARGIN_BASE)} all of it is Askus's. Askus keeps {inr(MARGIN_BASE)} + {MARGIN_SHARE * 100}% of the commission above {inr(MARGIN_BASE)}, at most {inr(MARGIN_MAX)} (reached at {inr(CAP_AT)}).</div>
        </div>
    </>
  );
}

/**
 * What Askus keeps out of each quote's commission, and the slab it follows. Super Admin only: the parent does not
 * render it for anyone else.
 */
export default function AskusCommissionSlab({ rows }: { rows: QuoteRow[] }) {
  const quotes = rows.filter((r) => r.insurer.trim()).map((r) => ({ r, c: calcQuote(r) })).filter((x) => x.c.commission != null);
    return (
    <div style={{ marginBottom: 14, padding: 14, border: '1px solid #99f6e4', borderRadius: 10, background: '#f0fdfa' }}>
      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>🔒 Askus Commission (visible to Super Admin only)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
        <SlabTable />
        {quotes.length > 0 && (
          <table style={{ borderCollapse: 'collapse', background: '#fff', minWidth: 330 }}>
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
