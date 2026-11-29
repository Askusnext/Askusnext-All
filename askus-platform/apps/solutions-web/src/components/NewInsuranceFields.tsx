import type { CSSProperties, ReactNode } from 'react';
import { DatePicker, Form, Input, InputNumber, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import type { NewInsuranceTicketData } from '../types';

// The same questions and choices as the Askus Insurance website's quote request.
const CATEGORIES = ['Car', 'Bike', 'Auto', 'Commercial vehicle'];
const VEHICLE_STATUS = ['New vehicle', 'Existing vehicle', 'Used vehicle'];
const FUELS = ['Petrol', 'Diesel', 'CNG', 'Electric', 'LPG'];
const COVERS = ['Comprehensive', 'Third Party'];
const INSURERS = [
  'Acko General', 'Bajaj Allianz', 'Cholamandalam MS', 'Digit', 'Future Generali', 'HDFC ERGO', 'ICICI Lombard',
  'IFFCO Tokio', 'Kotak General', 'Liberty General', 'National Insurance', 'New India Assurance', 'Oriental Insurance',
  'Raheja QBE', 'Reliance General', 'Royal Sundaram', 'SBI General', 'Shriram General', 'Tata AIG', 'United India',
  'Universal Sompo', 'Zuno General', 'Other / not sure',
];
const ADDONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Personal Accident Cover'];
const PREV_TYPES = ['Comprehensive', 'Third Party', 'Own Damage only', 'Not sure'];
const NCB = ['0%', '20%', '25%', '35%', '45%', '50%'];
const YES_NO = ['No', 'Yes'];

const opts = (list: string[]) => list.map((v) => ({ value: v, label: v }));
const required = [{ required: true, message: 'Required' }];

const card: CSSProperties = { background: '#fff', borderRadius: 14, boxShadow: '0 2px 16px rgba(21,101,192,0.08)', padding: '20px 24px 8px', marginBottom: 16 };
const title: CSSProperties = { fontSize: 13, fontWeight: 700, color: '#1565C0', marginBottom: 16, paddingBottom: 10, borderBottom: '1px solid #e8f0fe' };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' };
const item: CSSProperties = { marginBottom: 14 };
const wide: CSSProperties = { marginBottom: 14, gridColumn: '1 / -1' };
const full = { width: '100%' };

const Card = ({ heading, children }: { heading: string; children: ReactNode }) => (
  <div style={card}><div style={title}>{heading}</div><div style={grid}>{children}</div></div>
);

export default function NewInsuranceFields() {
  const form = Form.useFormInstance();
  const status = Form.useWatch('niVehicleStatus', form) as string | undefined;
  const cover = Form.useWatch('niCoverType', form) as string | undefined;
  const isNewVehicle = status === 'New vehicle';

  return (
    <>
      <Card heading="🚗 Vehicle Details">
        <Form.Item name="niCategory" label="Vehicle Category" rules={required} style={item}><Select options={opts(CATEGORIES)} placeholder="Select category" /></Form.Item>
        <Form.Item name="niVehicleStatus" label="Vehicle Status" rules={required} style={item}><Select options={opts(VEHICLE_STATUS)} placeholder="Select status" /></Form.Item>
        <Form.Item name="niRegNo" label="Registration No." rules={isNewVehicle ? [] : required} extra={isNewVehicle ? 'Leave empty if not registered yet' : undefined} style={item}><Input placeholder="TN40AE6775" /></Form.Item>
        <Form.Item name="niMakeModel" label="Make and Model" rules={required} style={item}><Input placeholder="Maruti Alto 800" /></Form.Item>
        <Form.Item name="niVariant" label="Variant" style={item}><Input placeholder="LXI (796 CC)" /></Form.Item>
        <Form.Item name="niFuel" label="Fuel Type" rules={required} style={item}><Select options={opts(FUELS)} placeholder="Select fuel" /></Form.Item>
        {!isNewVehicle && <Form.Item name="niRegistrationDate" label="Registration Date" rules={required} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>}
        <Form.Item name="niManufactureMonth" label="Manufacturing Month" rules={required} style={item}><DatePicker style={full} picker="month" format="MMM YYYY" /></Form.Item>
      </Card>

      <Card heading="🛡️ New Cover Required">
        <Form.Item name="niCoverType" label="Cover Type" rules={required} style={item}><Select options={opts(COVERS)} placeholder="Select cover" /></Form.Item>
        {cover !== 'Third Party' && (
          <Form.Item name="niIdv" label="IDV (INR)" rules={[{ required: true, message: 'Required' }, { type: 'number', min: 10000, message: 'IDV must be at least 10,000' }]} style={item}><InputNumber style={full} placeholder="500000" /></Form.Item>
        )}
        <Form.Item name="niInsurers" label="Preferred Insurers" style={wide}><Select mode="multiple" options={opts(INSURERS)} placeholder="Any insurer" /></Form.Item>
        <Form.Item name="niAddons" label="Add-ons" style={wide}>
          <Select mode="multiple" options={opts(cover === 'Third Party' ? ['Personal Accident Cover'] : ADDONS)} placeholder="Optional" />
        </Form.Item>
      </Card>

      {!isNewVehicle && (
        <Card heading="📄 Previous Policy Details">
          <Form.Item name="niPrevPolicyType" label="Previous Policy Type" rules={required} style={item}><Select options={opts(PREV_TYPES)} placeholder="Select type" /></Form.Item>
          <Form.Item name="niPrevInsurer" label="Previous Insurer" rules={required} style={item}><Select showSearch options={opts(INSURERS)} placeholder="Select insurer" /></Form.Item>
          <Form.Item name="niPrevExpiry" label="Existing Policy Expiry Date" rules={required} style={item}><DatePicker style={full} format="DD/MM/YYYY" /></Form.Item>
          <Form.Item name="niExpiredOver90" label="Expired More Than 90 Days Ago?" style={item}><Select options={opts(YES_NO)} placeholder="Select" /></Form.Item>
          <Form.Item name="niClaimMade" label="Claim Made in Last Policy?" style={item}><Select options={opts(YES_NO)} placeholder="Select" /></Form.Item>
          <Form.Item name="niNcb" label="Previous Year NCB" style={item}><Select options={opts(NCB)} placeholder="Select NCB" /></Form.Item>
          <Form.Item name="niOwnershipChanged" label="Ownership Changed?" style={item}><Select options={opts(YES_NO)} placeholder="Select" /></Form.Item>
        </Card>
      )}

      <Card heading="👤 Owner Details">
        <Form.Item name="ownerName" label="Full Name (as on RC)" rules={required} style={item}><Input placeholder="Full name" /></Form.Item>
        <Form.Item name="niOwnerType" label="Owner Type" style={item}><Select options={opts(['Individual', 'Corporate'])} placeholder="Select" /></Form.Item>
        <Form.Item name="niGender" label="Gender" style={item}><Select allowClear options={opts(['Male', 'Female'])} placeholder="Select" /></Form.Item>
        <Form.Item name="mobile" label="Mobile" rules={[{ required: true, message: 'Required' }, { pattern: /^(\+91[\s-]?)?[6-9]\d{9}$/, message: 'Enter a valid 10-digit mobile number' }]} style={item}><Input placeholder="10-digit mobile" /></Form.Item>
        <Form.Item name="niEmail" label="Email" rules={[{ type: 'email', message: 'Enter a valid email' }]} style={item}><Input placeholder="name@example.com" /></Form.Item>
        <Form.Item name="niOnLoan" label="Vehicle on Loan?" style={item}><Select options={opts(YES_NO)} placeholder="Select" /></Form.Item>
        <Form.Item name="address" label="Address" style={wide}><Input placeholder="Door no., street, area" /></Form.Item>
        <Form.Item name="niCity" label="City" style={item}><Input placeholder="City" /></Form.Item>
        <Form.Item name="niPincode" label="Pincode" rules={[{ pattern: /^\d{6}$/, message: 'Enter a 6-digit pincode' }]} style={item}><Input maxLength={6} placeholder="641001" /></Form.Item>
      </Card>
    </>
  );
}

const day = (v: unknown, format = 'YYYY-MM-DD') => (v as Dayjs | undefined)?.format(format);

/** Form values (niXxx plus the shared owner fields) to the saved record. */
export function toNewInsuranceData(v: Record<string, any>): NewInsuranceTicketData {
  const isNewVehicle = v.niVehicleStatus === 'New vehicle';
  const previous = isNewVehicle ? {} : {
    registrationDate: day(v.niRegistrationDate),
    previousPolicyType: v.niPrevPolicyType,
    previousInsurer: v.niPrevInsurer,
    previousExpiry: day(v.niPrevExpiry),
    expiredOver90Days: v.niExpiredOver90,
    claimMade: v.niClaimMade,
    previousNcb: v.niNcb,
    ownershipChanged: v.niOwnershipChanged,
  };
  return {
    vehicleCategory: v.niCategory,
    vehicleStatus: v.niVehicleStatus,
    registrationNumber: v.niRegNo?.toUpperCase(),
    makeAndModel: v.niMakeModel,
    variant: v.niVariant,
    fuelType: v.niFuel,
    manufactureMonth: day(v.niManufactureMonth, 'YYYY-MM'),
    coverType: v.niCoverType,
    idv: v.niCoverType === 'Third Party' ? undefined : v.niIdv,
    preferredInsurers: v.niInsurers ?? [],
    addOns: (v.niAddons ?? []).filter((a: string) => v.niCoverType !== 'Third Party' || a === 'Personal Accident Cover'),
    ...previous,
    ownerType: v.niOwnerType,
    gender: v.niGender,
    email: v.niEmail,
    address: v.address,
    city: v.niCity,
    pincode: v.niPincode,
    vehicleOnLoan: v.niOnLoan,
  };
}

/** The saved record back to form values, for editing. */
export function fromNewInsuranceData(d: NewInsuranceTicketData): Record<string, unknown> {
  const date = (s?: string) => (s ? dayjs(s) : undefined);
  return {
    niCategory: d.vehicleCategory, niVehicleStatus: d.vehicleStatus, niRegNo: d.registrationNumber, niMakeModel: d.makeAndModel,
    niVariant: d.variant, niFuel: d.fuelType, niRegistrationDate: date(d.registrationDate),
    niManufactureMonth: date(d.manufactureMonth ? `${d.manufactureMonth}-01` : undefined),
    niCoverType: d.coverType, niIdv: d.idv, niInsurers: d.preferredInsurers, niAddons: d.addOns,
    niPrevPolicyType: d.previousPolicyType, niPrevInsurer: d.previousInsurer, niPrevExpiry: date(d.previousExpiry),
    niExpiredOver90: d.expiredOver90Days, niClaimMade: d.claimMade, niNcb: d.previousNcb, niOwnershipChanged: d.ownershipChanged,
    niOwnerType: d.ownerType, niGender: d.gender, niEmail: d.email, address: d.address, niCity: d.city, niPincode: d.pincode, niOnLoan: d.vehicleOnLoan,
  };
}
