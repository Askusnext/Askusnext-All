import { useState } from 'react';
import { Radio, Typography } from 'antd';
import { NATIONAL_GRID, NEW_INDIA_GRID, ORIENTAL_GRID, type GridSection } from '../lib/commissionGrids';

/** One payout grid: a table of rates by monthly premium slab, with its remarks. Add another entry to GRIDS for a new grid. */
interface Grid {
  title: string;
  source: string;
  groups: { label: string; span: number }[];
  columns: { label: string; hint?: string }[];
  rows: { slab: string; rates: number[] }[];
  remarks: string[];
  features: string[];
}

export const GRIDS: Grid[] = [
  {
    title: 'Private car, Tamil Nadu',
    source: 'HDFC Ergo. Comprehensive and SAOD, IRDA commission plus reward. The sheet says effective from Feb 25.',
    groups: [{ label: 'Comprehensive', span: 2 }, { label: 'SAOD', span: 3 }],
    columns: [
      { label: 'Others', hint: 'Petrol, hybrid, EV' },
      { label: 'Non petrol, no NCB', hint: 'Diesel, CNG, LPG' },
      { label: 'Petrol' },
      { label: 'Non petrol, NCB' },
      { label: 'Non petrol, no NCB' },
    ],
    rows: [
      { slab: '0 to 10K', rates: [15, 10, 15, 11, 10] },
      { slab: '10K to 50K', rates: [17.5, 10, 17.5, 12, 10] },
      { slab: '50K to 1 L', rates: [20, 12, 20, 13, 10] },
      { slab: '1 L to 2 L', rates: [22, 12, 22, 14, 10.5] },
      { slab: 'Above 2 L', rates: [23, 12.5, 23, 15, 10.5] },
    ],
    remarks: [
      'Slabs are by the partner\'s gross written premium (GWP) for the month.',
      'SAOD: no distinction between NCB and no NCB for BDE calculation.',
      'Non petrol means diesel, CNG, LPG and others. "Others" means petrol, hybrid, EV, petrol with or without NCB, and non-petrol with NCB.',
      'New business is treated as NCB.',
    ],
    features: [
      'Policies up to 10 years old: zero depreciation, nil depreciation or bumper to bumper (NCB mandatory above 5 years)',
      'Discount up to 89.5%',
      'Unlimited nil depreciation claims a year',
      'Up to 23% payout',
      'Cashless garages across India',
    ],
  },
];

const th = { padding: '10px 14px', background: '#0f766e', color: '#fff', fontSize: 14, textAlign: 'left' as const, borderRight: '1px solid rgba(255,255,255,.25)' };
const td = { padding: '10px 14px', fontSize: 15, borderBottom: '1px solid #e5e7eb' };

interface Company { id: string; name: string; valid: string; sections?: GridSection[]; grids?: Grid[] }

const COMPANIES: Company[] = [
  { id: 'oriental', name: 'Oriental Insurance', valid: 'Circular HO/MKTG/2026-27/CR-8811, dated 29.06.2026. In force 1 July 2026 to 31 March 2027. Maximum commission, all channels including MISP, except OEM business. A bundled policy pays no TP commission in later years, and many motor rates fall as the discount given to the customer rises.', sections: ORIENTAL_GRID },
  { id: 'national', name: 'National Insurance', valid: 'Master circular 39/2026-27, dated 1 Oct 2026. Remuneration plus reward, for Q3 only: 1 October to 31 December 2026. Excludes MISPs and auto tie-ups. Restricted RTOs get lower rates (two-wheelers in 99 RTOs, cars in 31, goods above 48,000 kg in 12); Tamil Nadu is on all three lists. National counts a policy new to NIC as fresh.', sections: NATIONAL_GRID },
  { id: 'new-india', name: 'New India Assurance', valid: 'Q3 2026-27 Motor Commission & Incentive Structure: 1 October to 31 December 2026. Motor only. Rates include rewards and incentives; most incentives are subject to eligibility criteria. The sheet is for reference: the official circular prevails.', sections: NEW_INDIA_GRID },
  { id: 'tn-car', name: 'HDFC Ergo', valid: '', grids: GRIDS },
];

export function SectionTable({ section, isMatch, onlyMatching }: { section: GridSection; isMatch?: (r: GridSection['rows'][number]) => boolean; onlyMatching?: boolean }) {
  let last = '';
  return (
    <div style={{ overflowX: 'auto', background: '#fff', border: '1px solid #e5e7eb' }}>
      <table className="m-cards" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 640 }}>
        <thead>
          <tr><th style={th}>Case</th><th style={th}>Commission</th><th style={th}>Details</th></tr>
        </thead>
        <tbody>
          {section.rows.filter((r) => !onlyMatching || !isMatch || isMatch(r)).map((r, i) => {
            const hit = !!isMatch?.(r);
            const head = r.group !== last ? <tr key={'g' + i}><td colSpan={3} style={{ ...td, background: '#f1f5f9', fontWeight: 700, fontSize: 13, textTransform: 'uppercase', color: '#475569' }}>{r.group}</td></tr> : null;
            last = r.group;
            return [
              head,
              <tr key={i} style={hit ? { background: '#dcfce7', outline: '2px solid #16a34a', outlineOffset: -2 } : undefined}>
                <td style={{ ...td, fontWeight: 600 }}>{hit && <span style={{ color: '#15803d', marginRight: 6 }}>✓</span>}{r.label}</td>
                <td style={{ ...td, fontWeight: 700 }}>{r.rate ?? <span style={{ color: '#94a3b8', fontWeight: 400 }}>Not listed</span>}</td>
                <td style={{ ...td, color: '#475569', fontSize: 14 }}>{r.detail}</td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

export function PartnerGrid({ g }: { g: Grid }) {
  return (
    <section style={{ marginBottom: 32 }}>
      <Typography.Title level={4} style={{ marginBottom: 4 }}>{g.title}</Typography.Title>
      <p style={{ color: '#475569', maxWidth: 720, marginTop: 0 }}>{g.source}</p>
      <div style={{ overflowX: 'auto', background: '#fff', border: '1px solid #e5e7eb' }}>
        <table className="m-slide" style={{ borderCollapse: 'collapse', width: '100%', minWidth: 640 }}>
          <thead>
            <tr>
              <th style={th} rowSpan={2}>Monthly GWP slab</th>
              {g.groups.map((x) => <th key={x.label} style={{ ...th, textAlign: 'center' }} colSpan={x.span}>{x.label}</th>)}
            </tr>
            <tr>
              {g.columns.map((c) => (
                <th key={c.label} style={{ ...th, fontWeight: 600 }}>
                  {c.label}{c.hint && <div style={{ fontWeight: 400, fontSize: 12 }}>{c.hint}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {g.rows.map((r) => (
              <tr key={r.slab}>
                <td style={{ ...td, fontWeight: 700 }}>{r.slab}</td>
                {r.rates.map((v, i) => <td key={i} style={td}>{v}%</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 32, marginTop: 14 }}>
        <div style={{ flex: '1 1 320px' }}>
          <strong>Remarks</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>{g.remarks.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <div style={{ flex: '1 1 320px' }}>
          <strong>Features</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>{g.features.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      </div>
    </section>
  );
}

/**
 * Payout grids, for staff. The company chosen at the top decides which grid is shown.
 * Askus Partners (the Agent role) never see this page: the menu and the route both check.
 */
export default function GridDetailsPage() {
  const [companyId, setCompanyId] = useState(COMPANIES[0].id);
  const [sectionId, setSectionId] = useState<Record<string, string>>({});
  const company = COMPANIES.find((c) => c.id === companyId) ?? COMPANIES[0];
  const section = company.sections?.find((x) => x.id === sectionId[company.id]) ?? company.sections?.[0];

  return (
    <div style={{ padding: 24, width: '100%' }}>
      <Typography.Title level={3} style={{ marginTop: 0 }}>Grid Details</Typography.Title>
      <Radio.Group
        optionType="button" buttonStyle="solid" size="large" value={company.id}
        onChange={(e) => setCompanyId(e.target.value)}
        options={COMPANIES.map((c) => ({ value: c.id, label: c.name }))}
        style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 8 }}
      />
      {company.valid && <p style={{ color: '#475569', maxWidth: 760, marginTop: 0 }}>{company.valid}</p>}

      {company.sections && section && (
        <>
          <Radio.Group
            optionType="button" value={section.id}
            onChange={(e) => setSectionId({ ...sectionId, [company.id]: e.target.value })}
            options={company.sections.map((x) => ({ value: x.id, label: x.title }))}
            style={{ marginBottom: 14, display: 'flex', flexWrap: 'wrap', gap: 6 }}
          />
          <SectionTable section={section} />
        </>
      )}
      {company.grids?.map((g) => <PartnerGrid key={g.title} g={g} />)}
    </div>
  );
}
