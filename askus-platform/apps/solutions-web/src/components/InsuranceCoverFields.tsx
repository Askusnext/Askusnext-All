import type { CSSProperties, ReactNode } from 'react';
import { Checkbox, Form, Input, InputNumber, Radio, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import FileField from './FileField';
import { MIN_EXPIRED_PHOTOS } from '../api/workItemFiles';
import type { InsuranceDetails } from '../types';

// These lists match what the database accepts.
const COVERS = ['Comprehensive', 'Third Party'];
const RELATIONSHIPS = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];
const INSURERS = [
  'Acko General', 'Bajaj Allianz', 'Cholamandalam MS', 'Digit', 'Future Generali', 'HDFC ERGO', 'ICICI Lombard',
  'IFFCO Tokio', 'Kotak General', 'Liberty General', 'National Insurance', 'New India Assurance', 'Oriental Insurance',
  'Raheja QBE', 'Reliance General', 'Royal Sundaram', 'SBI General', 'Shriram General', 'Tata AIG', 'United India',
  'Universal Sompo', 'Zuno General', 'Other / not sure',
];
const ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Personal Accident Cover'];
const BIKE_ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Invoice Price Cover'];
const BIKE_ACCIDENT_COVERS = ['Owner-Driver PA Cover', 'Paid Driver Cover', 'TPPD Cover'];
export const VEHICLE_TYPES = [
  { value: 'Car', label: 'Car' }, { value: 'Bike', label: 'Bike' }, { value: 'Auto', label: 'Auto' }, { value: 'Commercial', label: 'Commercial vehicle' },
];

/** The add-ons on offer. Third Party cover has no own-damage add-ons; for a bike, accident covers are their own list. */
const addOnsFor = (vehicleType?: string, cover?: string) => {
  if (vehicleType === 'Bike') return cover === 'Third Party' ? [] : BIKE_ADDONS;
  return cover === 'Third Party' ? ['Personal Accident Cover'] : ADDONS;
};

const opts = (list: string[]) => list.map((v) => ({ value: v, label: v }));

const card: CSSProperties = { background: '#fff', borderRadius: 14, boxShadow: '0 2px 16px rgba(21,101,192,0.08)', padding: '20px 24px 8px', marginBottom: 16 };
const title: CSSProperties = { fontSize: 13, fontWeight: 700, color: '#1565C0', marginBottom: 16, paddingBottom: 10, borderBottom: '1px solid #e8f0fe' };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' };
const item: CSSProperties = { marginBottom: 14 };
const wide: CSSProperties = { marginBottom: 14, gridColumn: '1 / -1' };
const full = { width: '100%' };

const Card = ({ heading, children }: { heading: string; children: ReactNode }) => (
  <div style={card}><div style={title}>{heading}</div><div style={grid}>{children}</div></div>
);

/** The old policy has run out: its expiry date is before today. */
export const isPolicyExpired = (expiry?: Dayjs | string | null) => !!expiry && dayjs(expiry).isBefore(dayjs(), 'day');

/** The lower half of the single insurance form: the cover wanted next, the nominee, and (while creating) the files. */
export default function InsuranceCoverFields({ isEdit, mandatory }: { isEdit: boolean; mandatory: boolean }) {
  const form = Form.useFormInstance();
  const cover = Form.useWatch('newCoverType', form) as string | undefined;
  const vehicleType = Form.useWatch('vehicleType', form) as string | undefined;
  const isBike = vehicleType === 'Bike';
  const addOnChoices = addOnsFor(vehicleType, cover);
  const nomineeName = Form.useWatch('nomineeName', form) as string | undefined;
  const expired = isPolicyExpired(Form.useWatch('expiryDate', form) as Dayjs | undefined);
  // Older items have no cover or nominee yet: editing them does not force these until one is started.
  const needed = mandatory || !!cover || !!nomineeName;
  const rules = needed ? [{ required: true, message: 'Required' }] : [];

  return (
    <>
      <Card heading="🆕 New Cover Required">
        <Form.Item name="newCoverType" label="Cover Type" rules={rules} style={item}><Select options={opts(COVERS)} placeholder="Select cover" /></Form.Item>
        {cover !== 'Third Party' && (
          <Form.Item name="newIdv" label="New IDV (INR)" rules={[...rules, { type: 'number', min: 10000, message: 'IDV must be at least 10,000' }]} style={item}><InputNumber style={full} placeholder="500000" /></Form.Item>
        )}
        <Form.Item name="preferredInsurers" label="Preferred Insurers" style={wide}><Select mode="multiple" options={opts(INSURERS)} placeholder="Any insurer" /></Form.Item>
        {!isBike && (
          <Form.Item name="addOns" label="Add-ons" style={wide}>
            <Select mode="multiple" options={opts(addOnChoices)} placeholder="Optional" />
          </Form.Item>
        )}
        {isBike && addOnChoices.length > 0 && (
          <Form.Item name="addOns" label="Add-ons" style={item}>
            <Checkbox.Group options={opts(addOnChoices)} style={{ flexDirection: 'column', gap: 8 }} />
          </Form.Item>
        )}
        {isBike && (
          <Form.Item name="accidentCovers" label="Accident Covers" style={item}>
            <Checkbox.Group options={opts(BIKE_ACCIDENT_COVERS)} style={{ flexDirection: 'column', gap: 8 }} />
          </Form.Item>
        )}
        {isBike && (
          <Form.Item name="planDurationYears" label="Plan Duration" initialValue={1} style={wide}>
            <Radio.Group options={[1, 2, 3].map((y) => ({ value: y, label: `${y} Year` }))} />
          </Form.Item>
        )}
      </Card>

      <Card heading="👪 Nominee Details">
        <Form.Item name="nomineeName" label="Nominee Name" rules={rules} style={item}><Input maxLength={80} placeholder="Full name" /></Form.Item>
        <Form.Item name="nomineeRelationship" label="Relationship" rules={rules} style={item}><Select options={opts(RELATIONSHIPS)} placeholder="Select" /></Form.Item>
        <Form.Item name="nomineeAge" label="Nominee Age" rules={[...rules, { type: 'integer', min: 1, max: 120, message: 'Enter an age from 1 to 120' }]} style={item}><InputNumber style={full} placeholder="Age" /></Form.Item>
      </Card>

      {/* While editing, files are managed on the work item's Documents tab. */}
      {!isEdit && (
        <>
          <Card heading="📎 Documents">
            <FileField name="docInsurance" label="Current Insurance Copy" style={item} />
            <FileField name="docRC" label="RC" min={1} max={2} style={item} />
            <FileField name="docAadhaar" label="Aadhaar" min={1} max={2} style={item} />
            <FileField name="docPAN" label="PAN" min={1} style={item} />
          </Card>
          {expired && (
            <Card heading="📷 Vehicle Photos (insurance expired)">
              <FileField name="docPhotos" label="Vehicle Photos" min={MIN_EXPIRED_PHOTOS} max={20} photos style={wide} />
            </Card>
          )}
        </>
      )}
    </>
  );
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Form values to the record the API stores. Returns null when no cover was entered. */
export function toInsuranceDetails(v: Record<string, any>): InsuranceDetails | null {
  if (!v.newCoverType) return null;
  const year = Number(v.year);
  const isBike = v.vehicleType === 'Bike';
  const allowed = addOnsFor(v.vehicleType, v.newCoverType);
  return {
    vehicleType: v.vehicleType,
    // Choices left over from another vehicle type are dropped.
    accidentCovers: isBike ? v.accidentCovers ?? [] : [],
    planDurationYears: isBike ? v.planDurationYears ?? 1 : undefined,
    vehicleYear: Number.isInteger(year) && year > 0 ? year : undefined,
    fuelType: v.fuelType || undefined,
    vehicleColour: text(v.colour),
    chassisNumber: text(v.chassisNo),
    engineNumber: text(v.engineNo),
    ownerAddress: text(v.address),
    newCoverType: v.newCoverType,
    newIdv: v.newCoverType === 'Third Party' ? undefined : v.newIdv,
    preferredInsurers: v.preferredInsurers ?? [],
    addOns: (v.addOns ?? []).filter((a: string) => allowed.includes(a)),
    nominee: { fullName: text(v.nomineeName) ?? '', relationship: v.nomineeRelationship, age: v.nomineeAge },
  };
}

/** The stored record back to form values. */
export function fromInsuranceDetails(d: InsuranceDetails): Record<string, unknown> {
  return {
    vehicleType: d.vehicleType ?? undefined, accidentCovers: d.accidentCovers ?? [], planDurationYears: d.planDurationYears ?? 1,
    year: d.vehicleYear ?? undefined, fuelType: d.fuelType ?? undefined, colour: d.vehicleColour ?? undefined,
    chassisNo: d.chassisNumber ?? undefined, engineNo: d.engineNumber ?? undefined, address: d.ownerAddress ?? undefined,
    newCoverType: d.newCoverType, newIdv: d.newIdv ?? undefined, preferredInsurers: d.preferredInsurers, addOns: d.addOns,
    nomineeName: d.nominee?.fullName, nomineeRelationship: d.nominee?.relationship, nomineeAge: d.nominee?.age,
  };
}
