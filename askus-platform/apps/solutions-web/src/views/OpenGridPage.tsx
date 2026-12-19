import { Collapse, Radio, Typography } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { GENERAL_INSURERS } from '../lib/insurers';
import { NATIONAL_GRID, ORIENTAL_GRID, type GridSection } from '../lib/commissionGrids';
import { GRIDS, PartnerGrid, SectionTable } from './GridDetailsPage';
import { VEHICLE_TYPES } from '../components/InsuranceCoverFields';

/** Which grid sections belong to a vehicle type. An optional prefix keeps only the groups that start with it. */
const VEHICLE_GRIDS: Record<string, { ids: string[]; groupStartsWith?: string }> = {
  Car: { ids: ['car'] },
  Bike: { ids: ['two-wheeler'] },
  Auto: { ids: ['passenger'], groupStartsWith: '3-wheeler' },
  Commercial: { ids: ['goods', 'passenger', 'other-motor'] },
};

/** Grids we hold, by insurer. An insurer missing here has no grid uploaded yet. */
const SECTIONS: Record<string, GridSection[]> = {
  'Oriental Insurance': ORIENTAL_GRID,
  'National Insurance': NATIONAL_GRID,
};
const PARTNER_GRIDS: Record<string, { vehicles: string[] }> = { 'HDFC Ergo': { vehicles: ['Car'] } };

function sectionsFor(insurer: string, vehicle: string): GridSection[] {
  const want = VEHICLE_GRIDS[vehicle];
  if (!want) return [];
  return (SECTIONS[insurer] ?? [])
    .filter((s) => want.ids.includes(s.id))
    .map((s) => (want.groupStartsWith ? { ...s, rows: s.rows.filter((r) => r.group.startsWith(want.groupStartsWith!)) } : s))
    .filter((s) => s.rows.length > 0);
}
const hasPartnerGrid = (insurer: string, vehicle: string) => Boolean(PARTNER_GRIDS[insurer]?.vehicles.includes(vehicle));

/**
 * Every insurer's grid for one vehicle type, opened from the insurance form. Staff only: Askus Partners never reach it.
 * The vehicle type comes from the link (?vehicle=Bike) and can be changed here.
 */
export default function OpenGridPage() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('vehicle') ?? '';
  const vehicle = VEHICLE_GRIDS[asked] ? asked : 'Car';

  const rows = GENERAL_INSURERS.map((name) => ({
    name,
    sections: sectionsFor(name, vehicle),
    partner: hasPartnerGrid(name, vehicle),
  }));
  const withGrid = rows.filter((r) => r.sections.length > 0 || r.partner);
  const without = rows.filter((r) => r.sections.length === 0 && !r.partner);

  return (
    <div style={{ padding: 24, width: '100%' }}>
      <Typography.Title level={3} style={{ marginTop: 0 }}>Open Grid</Typography.Title>
      <Radio.Group
        optionType="button" buttonStyle="solid" size="large" value={vehicle}
        onChange={(e) => setParams({ vehicle: e.target.value })}
        options={VEHICLE_TYPES.map((v) => ({ value: v.value, label: v.label }))}
        style={{ marginBottom: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}
      />
      <p style={{ color: '#475569', maxWidth: 760, marginTop: 0 }}>
        Grids for {VEHICLE_TYPES.find((v) => v.value === vehicle)?.label.toLowerCase()} from every general insurer.
        {' '}{withGrid.length} of {rows.length} insurers have a grid uploaded.
      </p>

      <Collapse
        key={vehicle}
        defaultActiveKey={withGrid.slice(0, 1).map((r) => r.name)}
        items={withGrid.map((r) => ({
          key: r.name,
          label: <strong>{r.name}</strong>,
          children: (
            <>
              {r.sections.map((s) => (
                <div key={s.id} style={{ marginBottom: 16 }}>
                  {r.sections.length > 1 && <Typography.Title level={5}>{s.title}</Typography.Title>}
                  <SectionTable section={s} />
                </div>
              ))}
              {r.partner && GRIDS.map((g) => <PartnerGrid key={g.title} g={g} />)}
            </>
          ),
        }))}
      />

      {without.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <strong>No grid uploaded yet ({without.length})</strong>
          <p style={{ color: '#475569', margin: '6px 0 0' }}>{without.map((r) => r.name).join(', ')}</p>
        </div>
      )}
    </div>
  );
}
