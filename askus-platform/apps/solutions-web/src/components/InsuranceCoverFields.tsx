import type { CSSProperties, ReactNode } from 'react';
import { Button, Checkbox, Form, Input, InputNumber, Radio, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import FileField from './FileField';
import RcMatchCheck, { RcManualToggle } from './RcMatchCheck';
import { MIN_EXPIRED_PHOTOS } from '../api/workItemFiles';
import type { InsuranceDetails } from '../types';
import { insurerOptions } from '../lib/insurers';
import { canUseDocuments } from '../access';
import { useAppSelector } from '../store';

// These lists match what the database accepts.
export const COVERS = [
  { value: 'Comprehensive', label: 'Comprehensive' },
  { value: 'Zero Depreciation', label: 'Zero Depreciation (Comprehensive + Zero Dep)' },
  { value: 'Bundled', label: 'Bundled (Own Damage + long-term Third Party)' },
  { value: 'Third Party', label: 'Third Party' },
  { value: 'Standalone OD', label: 'Standalone Own Damage (SAOD)' },
];
const DEDUCTIBLES = [0, 500, 750, 1000, 1500, 2000, 2500, 3000];
const RELATIONSHIPS = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];
const ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Personal Accident Cover'];
const BIKE_ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Invoice Price Cover'];
const BIKE_ACCIDENT_COVERS = ['Owner-Driver PA Cover', 'Paid Driver Cover', 'TPPD Cover'];
const CAR_ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Key & Lock Replacement', 'Tyre Protector', 'Loss of Personal Belongings', 'Invoice Price Cover', 'Daily Allowance', 'RIM Damage Cover', 'NCB Protector'];
const PASSENGER_COVERS = ['₹1 Lac Unnamed Passenger Cover', '₹2 Lac Unnamed Passenger Cover'];
const CAR_ACCIDENT_COVERS = ['Owner-Driver PA Cover', 'Paid Driver Cover', ...PASSENGER_COVERS];
const CAR_ACCESSORY_COVERS = ['Bi-Fuel Kit Cover', 'Electrical Accessories', 'Non-Electrical Accessories'];

/** Cars and bikes have their own tick-box lists; other vehicles keep the general add-on list. */
const accidentCoversFor = (vehicleType?: string) => (vehicleType === 'Bike' ? BIKE_ACCIDENT_COVERS : vehicleType === 'Car' ? CAR_ACCIDENT_COVERS : []);
const accessoryCoversFor = (vehicleType?: string, cover?: string) => (vehicleType === 'Car' && cover !== 'Third Party' ? CAR_ACCESSORY_COVERS : []);
const hasTickLists = (vehicleType?: string) => vehicleType === 'Bike' || vehicleType === 'Car';

/** Only one passenger cover amount applies: ticking the other replaces the earlier one. */
export const onePassengerCover = (next: string[] = [], previous: string[] = []) => {
  const added = next.find((c) => PASSENGER_COVERS.includes(c) && !previous.includes(c));
  return added ? next.filter((c) => c === added || !PASSENGER_COVERS.includes(c)) : next;
};

const COMMERCIAL_COVERS = ['Comprehensive', 'Zero Depreciation', 'Third Party', 'Standalone OD'];
const COMMERCIAL_ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Legal Liability to Paid Driver', 'Legal Liability to Employees', 'Personal Accident Cover', 'Geographical Area Extension'];

/** Cover types on offer: a commercial vehicle has no bundled own-damage + long-term third-party plan. */
export const coversFor = (vehicleType?: string) => (vehicleType === 'Commercial' ? COVERS.filter((c) => COMMERCIAL_COVERS.includes(c.value)) : COVERS);

/** How the vehicle is used: commercial vehicles carry goods or passengers. */
export const usagesFor = (vehicleType?: string) => (vehicleType === 'Commercial'
  ? [{ value: 'Goods Carrying', label: 'Goods Carrying' }, { value: 'Passenger Carrying', label: 'Passenger Carrying' }, { value: 'Taxi', label: 'Taxi / Rental' }, { value: 'Miscellaneous', label: 'Miscellaneous (JCB, tractor, etc.)' }]
  : [{ value: 'Private', label: 'Private Vehicle' }, { value: 'Taxi', label: 'Taxi' }]);

export const fuelsFor = (vehicleType?: string) => (vehicleType === 'Commercial' ? ['Diesel', 'Petrol', 'CNG', 'CNG + Petrol', 'LPG', 'Electric'] : ['Petrol', 'Diesel', 'Electric', 'CNG', 'CNG + Petrol', 'Hybrid']);

export const VEHICLE_TYPES = [
  { value: 'Car', label: 'Car' }, { value: 'Bike', label: 'Bike' }, { value: 'Auto', label: 'Auto' }, { value: 'Commercial', label: 'Commercial vehicle' },
];

/** The add-ons on offer. Third Party cover has no own-damage add-ons; for a bike, accident covers are their own list. */
const addOnsFor = (vehicleType?: string, cover?: string) => {
  const list = hasTickLists(vehicleType) ? (cover === 'Third Party' ? [] : vehicleType === 'Bike' ? BIKE_ADDONS : CAR_ADDONS)
    : cover === 'Third Party' ? ['Personal Accident Cover', ...(vehicleType === 'Commercial' ? ['Legal Liability to Paid Driver'] : [])]
      : vehicleType === 'Commercial' ? COMMERCIAL_ADDONS : ADDONS;
  // The Zero Depreciation cover already includes the add-on of the same name.
  return cover === 'Zero Depreciation' ? list.filter((a) => a !== 'Zero Depreciation') : list;
};

const opts = (list: string[]) => list.map((v) => ({ value: v, label: v }));

const card: CSSProperties = {
  background: '#fff', borderRadius: 18, border: '1px solid #e9edf3',
  boxShadow: '0 1px 2px rgba(15,23,42,.04), 0 12px 28px -20px rgba(15,23,42,.25)',
  padding: '18px clamp(16px, 3vw, 24px) 6px', marginBottom: 14,
};
const title: CSSProperties = {
  fontSize: 14.5, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.01em',
  marginBottom: 11, paddingBottom: 10, borderBottom: '1px dashed #e2e8f0',
  display: 'flex', alignItems: 'center', gap: 10,
};
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 18px' };
const item: CSSProperties = { marginBottom: 11 };
const wide: CSSProperties = { marginBottom: 11, gridColumn: '1 / -1' };
const full = { width: '100%' };

// Each card's heading starts with its emoji, which becomes a tone-coloured icon badge; the surrounding
// card carries the matching tone-* class, so the badge and the card's top accent strip stay in sync.
const Card = ({ heading, tone, children, cols = 2 }: { heading: string; tone: string; children: ReactNode; cols?: number }) => {
  const [icon, ...rest] = heading.split(' ');
  return (
    <div className={`tf-card tone-${tone}`} style={card}>
      <div style={title}><span className="workspace-module-icon">{icon}</span>{rest.join(' ')}</div>
      <div style={cols === 2 ? grid : { ...grid, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{children}</div>
    </div>
  );
};

/** The old policy has run out: its expiry date is before today. */
export const isPolicyExpired = (expiry?: Dayjs | string | null) => !!expiry && dayjs(expiry).isBefore(dayjs(), 'day');

/** The lower half of the single insurance form: the cover wanted next, the nominee, and (while creating) the files. */
export default function InsuranceCoverFields({ isEdit, mandatory }: { isEdit: boolean; mandatory: boolean }) {
  const form = Form.useFormInstance();
  const cover = Form.useWatch('newCoverType', form) as string | undefined;
  const vehicleType = Form.useWatch('vehicleType', form) as string | undefined;
  const isBike = vehicleType === 'Bike';
  // The grids are staff only: an Askus Partner (Agent) never gets the button.
  const canOpenGrid = canUseDocuments(useAppSelector((s) => s.auth.user?.role));
  // The grid is matched to this vehicle, so it opens only once every vehicle detail is in (Variant is optional).
  const vehicle = (Form.useWatch([], form) ?? {}) as Record<string, unknown>;
  const vehicleComplete = ['vehicleType', 'vehicleUsage', 'registrationDate', 'manufactureMonth', 'vehicleRegNo', 'make', 'model', 'fuelType', 'colour', 'chassisNo', 'engineNo']
    .every((k) => String(vehicle[k] ?? '').trim());
  const openGrid = () => {
    const q = new URLSearchParams({ vehicle: vehicleType ?? '' });
    const reg = dayjs(vehicle.registrationDate as Dayjs | undefined);
    if (reg.isValid()) q.set('reg', reg.format('YYYY-MM-DD'));
    if (vehicle.fuelType) q.set('fuel', String(vehicle.fuelType));
    if (vehicle.vehicleUsage) q.set('usage', String(vehicle.vehicleUsage));
    if (cover) q.set('cover', cover);
    window.open(`/open-grid?${q.toString()}`, '_blank');
  };
  const addOnChoices = addOnsFor(vehicleType, cover);
  const accidentChoices = accidentCoversFor(vehicleType);
  const accessoryChoices = accessoryCoversFor(vehicleType, cover);
  const isCompany = Form.useWatch('ownerType', form) === 'Corporate';
  const expiryDate = Form.useWatch('expiryDate', form) as Dayjs | undefined; // always called: a hook cannot sit behind a condition
  const expired = isPolicyExpired(expiryDate);
  const ownershipChanged = Form.useWatch('ownershipTransfer', form) === 'Yes';
  // Older items have no cover yet: editing them does not force this until one is started. Nominee details are optional.
  const needed = mandatory || !!cover;
  const rules = needed ? [{ required: true, message: 'Required' }] : [];
  const nomineeRules: { required: boolean; message: string }[] = [];
  const previousOwnerRules = ownershipChanged ? [{ required: true, message: 'Required' }] : [];

  return (
    <>
      <Card heading="🆕 New Cover Required" tone="teal" cols={3}>
        <Form.Item name="newCoverType" label="Cover Type" rules={rules} style={item}><Select options={coversFor(vehicleType)} placeholder="Select cover" /></Form.Item>
        {cover !== 'Third Party' && (
          <Form.Item name="newIdv" label="New IDV (INR)" rules={[...rules, { type: 'number', min: 10000, message: 'IDV must be at least 10,000' }]} style={item}><InputNumber style={full} placeholder="500000" /></Form.Item>
        )}
        <Form.Item name="netPremium" label="Net Premium (INR)" style={item}><InputNumber style={full} placeholder="15000" /></Form.Item>
        {cover !== 'Third Party' && (
          <Form.Item name="voluntaryDeductible" label="Voluntary Deductible (INR)" style={item}>
            <Select allowClear options={DEDUCTIBLES.map((v) => ({ value: v, label: v === 0 ? 'None' : `₹${v}` }))} placeholder="None" />
          </Form.Item>
        )}
        <Form.Item name="discountPercent" label="Discount (%)" extra="Flexi discount asked from the insurer" style={item}>
          <InputNumber style={full} min={0} max={100} precision={0} placeholder="0" />
        </Form.Item>
        <div style={{ ...wide, display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <Form.Item name="preferredInsurers" label="Preferred Insurers" style={{ ...item, flex: 1, minWidth: 0 }}><Select mode="multiple" options={insurerOptions('Other / not sure')} placeholder="Any insurer" /></Form.Item>
          {canOpenGrid && (
            <Button style={{ marginTop: 31 }} disabled={!vehicleComplete} title={vehicleComplete ? undefined : 'Fill in all the vehicle details first'}
              onClick={openGrid}>
              Open grid
            </Button>
          )}
        </div>
        {!hasTickLists(vehicleType) && (
          <Form.Item name="addOns" label="Add-ons" style={wide}>
            <Select mode="multiple" options={opts(addOnChoices)} placeholder="Optional" />
          </Form.Item>
        )}
        {/* Add-ons, accident covers, accessories and plan duration sit side by side, wrapping on narrow screens. */}
        <div style={{ ...wide, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0 18px', alignItems: 'start' }}>
        {hasTickLists(vehicleType) && addOnChoices.length > 0 && (
          <Form.Item name="addOns" label="Add-ons" style={item}>
            <Checkbox.Group options={opts(addOnChoices)} style={{ flexDirection: 'column', gap: 8 }} />
          </Form.Item>
        )}
        {accidentChoices.length > 0 && (
          <Form.Item name="accidentCovers" label="Accident Covers" normalize={onePassengerCover} extra={vehicleType === 'Car' ? 'Owner-Driver PA is a mandatory cover as per IRDAI guidelines.' : undefined} style={item}>
            <Checkbox.Group options={opts(accidentChoices)} style={{ flexDirection: 'column', gap: 8 }} />
          </Form.Item>
        )}
        {accessoryChoices.length > 0 && (
          <Form.Item name="accessoryCovers" label="Accessories Cover" style={item}>
            <Checkbox.Group options={opts(accessoryChoices)} style={{ flexDirection: 'column', gap: 8 }} />
          </Form.Item>
        )}
        {(isBike || vehicleType === 'Car') && (
          <Form.Item name="planDurationYears" label="Plan Duration" initialValue={1} style={item}>
            <Radio.Group style={{ display: 'flex', flexDirection: 'column', gap: 8 }} options={[1, 2, 3].map((y) => ({ value: y, label: `${y} Year` }))} />
          </Form.Item>
        )}
        </div>
      </Card>

      {!isCompany && (
        <Card heading="👪 Nominee Details" tone="pink">
          <Form.Item name="nomineeName" label="Nominee Name" rules={nomineeRules} style={item}><Input maxLength={80} placeholder="Full name" /></Form.Item>
          <Form.Item name="nomineeRelationship" label="Relationship" rules={nomineeRules} style={item}><Select options={opts(RELATIONSHIPS)} placeholder="Select" /></Form.Item>
          <Form.Item name="nomineeAge" label="Nominee Age" rules={[...nomineeRules, { type: 'integer', min: 1, max: 120, message: 'Enter an age from 1 to 120' }]} style={item}><InputNumber style={full} placeholder="Age" /></Form.Item>
        </Card>
      )}

      {/* Ownership transfer means the vehicle is used: the previous owner's details must be on record. */}
      {ownershipChanged && (
        <Card heading="🔁 Previous Owner Details" tone="amber">
          <Form.Item name="previousOwnerName" label="Previous Owner Name" rules={previousOwnerRules} style={item}><Input maxLength={80} placeholder="Full name" /></Form.Item>
          <Form.Item name="previousOwnerPhone" label="Previous Owner Phone" rules={[...previousOwnerRules, { pattern: /^\d{10}$/, message: 'Enter a 10-digit phone number' }]} style={item}><Input maxLength={10} placeholder="9876543210" /></Form.Item>
          <Form.Item name="previousOwnerAddress" label="Previous Owner Address" rules={previousOwnerRules} style={wide}><Input maxLength={300} placeholder="Address" /></Form.Item>
          <Form.Item name="previousOwnerCity" label="Previous Owner City" rules={previousOwnerRules} style={item}><Input maxLength={60} placeholder="City" /></Form.Item>
          <Form.Item name="previousOwnerPincode" label="Previous Owner Pincode" rules={[...previousOwnerRules, { pattern: /^\d{6}$/, message: 'Enter a 6-digit pincode' }]} style={item}><Input maxLength={6} placeholder="600001" /></Form.Item>
        </Card>
      )}

      {/* While editing, files are managed on the work item's Documents tab. */}
      {!isEdit && (
        <>
          <Card heading="📎 Documents" tone="red">
            <FileField name="docInsurance" label="Previous Insurance Copy" style={item} />
            <FileField name="docRC" label="RC" min={1} max={2} style={item} aside={<RcManualToggle />} />
            <FileField name="docAadhaar" label="Aadhaar" max={2} style={item} />
            <FileField name="docPAN" label="PAN" style={item} />
            <RcMatchCheck />
          </Card>
          {expired && (
            <Card heading="📷 Vehicle Photos (insurance expired)" tone="purple">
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
  const isBike = v.vehicleType === 'Bike';
  const keep = (chosen: string[] | undefined, offered: string[]) => (chosen ?? []).filter((c) => offered.includes(c));
  const yesNo = (x: unknown) => (x === 'Yes' ? true : x === 'No' ? false : undefined);
  const day = (x: unknown, format = 'YYYY-MM-DD') => (x ? dayjs(x as Dayjs).format(format) : undefined);
  const allowed = addOnsFor(v.vehicleType, v.newCoverType);
  return {
    vehicleType: v.vehicleType,
    // Choices left over from another vehicle type are dropped.
    accidentCovers: keep(v.accidentCovers, accidentCoversFor(v.vehicleType)),
    accessoryCovers: keep(v.accessoryCovers, accessoryCoversFor(v.vehicleType, v.newCoverType)),
    vehicleUsage: v.vehicleUsage || undefined,
    registrationDate: day(v.registrationDate),
    manufactureMonth: day(v.manufactureMonth, 'YYYY-MM'),
    tpExpiryDate: day(v.tpExpiryDate),
    claimMade: yesNo(v.claimMade),
    ownerType: v.ownerType || undefined,
    ownershipTransfer: yesNo(v.ownershipTransfer),
    previousOwnerName: v.ownershipTransfer === 'Yes' ? text(v.previousOwnerName) : undefined,
    previousOwnerAddress: v.ownershipTransfer === 'Yes' ? text(v.previousOwnerAddress) : undefined,
    previousOwnerCity: v.ownershipTransfer === 'Yes' ? text(v.previousOwnerCity) : undefined,
    previousOwnerPincode: v.ownershipTransfer === 'Yes' ? text(v.previousOwnerPincode) : undefined,
    previousOwnerPhone: v.ownershipTransfer === 'Yes' ? text(v.previousOwnerPhone) : undefined,
    planDurationYears: isBike || v.vehicleType === 'Car' ? v.planDurationYears ?? 1 : undefined,
    variant: text(v.variant),
    voluntaryDeductible: v.newCoverType === 'Third Party' ? undefined : v.voluntaryDeductible ?? undefined,
    discountPercent: v.discountPercent ?? undefined,
    fuelType: v.fuelType || undefined,
    vehicleColour: text(v.colour),
    chassisNumber: text(v.chassisNo),
    engineNumber: text(v.engineNo),
    ownerAddress: text(v.address),
    ownerCity: text(v.city),
    ownerPincode: text(v.pincode),
    newCoverType: v.newCoverType,
    newIdv: v.newCoverType === 'Third Party' ? undefined : v.newIdv,
    preferredInsurers: v.preferredInsurers ?? [],
    addOns: (v.addOns ?? []).filter((a: string) => allowed.includes(a)),
    // The nominee is optional: omit it unless at least the name was entered.
    nominee: text(v.nomineeName) ? { fullName: text(v.nomineeName) ?? '', relationship: v.nomineeRelationship, age: v.nomineeAge } : null,
  };
}

/** The stored record back to form values. */
export function fromInsuranceDetails(d: InsuranceDetails): Record<string, unknown> {
  const asYesNo = (x?: boolean | null) => (x === true ? 'Yes' : x === false ? 'No' : undefined);
  const asDate = (x?: string | null) => (x ? dayjs(x) : undefined);
  return {
    accessoryCovers: d.accessoryCovers ?? [], variant: d.variant ?? undefined, voluntaryDeductible: d.voluntaryDeductible ?? undefined, discountPercent: d.discountPercent ?? undefined, vehicleUsage: d.vehicleUsage ?? undefined,
    registrationDate: asDate(d.registrationDate), manufactureMonth: asDate(d.manufactureMonth ? `${d.manufactureMonth}-01` : null),
    tpExpiryDate: asDate(d.tpExpiryDate), claimMade: asYesNo(d.claimMade), ownerType: d.ownerType ?? undefined, ownershipTransfer: asYesNo(d.ownershipTransfer),
    previousOwnerName: d.previousOwnerName ?? undefined, previousOwnerAddress: d.previousOwnerAddress ?? undefined,
    previousOwnerCity: d.previousOwnerCity ?? undefined, previousOwnerPincode: d.previousOwnerPincode ?? undefined, previousOwnerPhone: d.previousOwnerPhone ?? undefined,
    vehicleType: d.vehicleType ?? undefined, accidentCovers: d.accidentCovers ?? [], planDurationYears: d.planDurationYears ?? 1,
    fuelType: d.fuelType ?? undefined, colour: d.vehicleColour ?? undefined,
    chassisNo: d.chassisNumber ?? undefined, engineNo: d.engineNumber ?? undefined, address: d.ownerAddress ?? undefined,
    city: d.ownerCity ?? undefined, pincode: d.ownerPincode ?? undefined,
    newCoverType: d.newCoverType, newIdv: d.newIdv ?? undefined, preferredInsurers: d.preferredInsurers, addOns: d.addOns,
    nomineeName: d.nominee?.fullName, nomineeRelationship: d.nominee?.relationship, nomineeAge: d.nominee?.age,
  };
}
