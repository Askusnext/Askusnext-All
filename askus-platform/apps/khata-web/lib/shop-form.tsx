'use client';
import { type FormEvent, useState } from 'react';
import { STATES } from './format';
import type { BusinessType, Shop } from './types';
import { Button, Choice, Field, Input, Select, cx } from './ui';

export const BUSINESS_TYPES: [BusinessType, string, string][] = [
  ['RETAILER', 'Retailer', 'Sells to people for their own use'], ['WHOLESALER', 'Wholesaler', 'Sells in bulk to other shops'], ['MANUFACTURER', 'Manufacturer', 'Makes goods and sells them'],
  ['DISTRIBUTOR', 'Distributor', 'Supplies a brand’s goods to shops'], ['SERVICES', 'Services', 'Repairs, salon, tuition and other work'], ['OTHER', 'Other', 'Anything else'],
];
type Values = Partial<Shop> & { name: string };
export function ShopForm({ shop, onSave, busy, label }: { shop?: Shop; onSave: (v: Values) => void; busy: boolean; label: string }) {
  const [v, setV] = useState<Values>({ name: '', ...shop });
  const [gst, setGst] = useState<'yes' | 'no'>(shop?.gstin ? 'yes' : 'no');
  const text = (k: keyof Values) => ({ value: (v[k] as string) ?? '', onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { name, businessType, category, phone, email, address, gstin, stateCode, upiId, invoicePrefix, invoiceTerms } = v;
    // A new shop sends only what was filled in; an existing one also sends cleared boxes as null.
    const all = { name, businessType, category, phone, email, address, gstin: gst === 'yes' ? gstin?.toUpperCase() : shop ? '' : undefined, stateCode, upiId, invoicePrefix: invoicePrefix || undefined, invoiceTerms };
    onSave(Object.fromEntries(Object.entries(all).filter(([, x]) => x !== undefined && (shop || x)).map(([k, x]) => [k, x === '' ? null : x])) as unknown as Values);
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <Field label="Shop name"><Input required maxLength={120} autoFocus={!shop} {...text('name')} /></Field>
      <fieldset><legend className="mb-1.5 text-[15px] font-medium">What kind of business is it?</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{BUSINESS_TYPES.map(([k, name, note]) => <label key={k} className={cx('cursor-pointer rounded-lg border px-3 py-2.5 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-petrol', v.businessType === k ? 'border-petrol bg-petrol-soft' : 'border-line hover:border-muted/50')}><input type="radio" name="businessType" required={!shop} checked={v.businessType === k} onChange={() => setV({ ...v, businessType: k })} className="sr-only" /><span className="block font-medium">{name}</span><span className="block text-sm leading-snug text-muted">{note}</span></label>)}</div></fieldset>
      <div><p className="mb-1.5 text-[15px] font-medium">Is the business GST registered?</p><Choice label="Is the business GST registered?" value={gst} onChange={setGst} options={[['yes', 'Yes'], ['no', 'No']]} />
        {gst === 'yes' && <div className="mt-3"><Field label="GSTIN" hint="15 letters and digits, printed on your bills"><Input required minLength={15} maxLength={15} className="uppercase" {...text('gstin')} /></Field></div>}</div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="State" hint="Decides CGST and SGST or IGST on bills"><Select {...text('stateCode')}><option value="">Choose state</option>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Select></Field>
        <Field label="UPI ID" hint="Customers pay you on this"><Input placeholder="shop@okbank" {...text('upiId')} /></Field>
        {shop && <>
          <Field label="Phone"><Input type="tel" {...text('phone')} /></Field>
          <Field label="Email"><Input type="email" {...text('email')} /></Field>
          <Field label="What you sell"><Input maxLength={60} placeholder="Grocery, clothes, repair" {...text('category')} /></Field>
          <Field label="Bill number prefix" hint="INV gives INV/26-27/0001"><Input maxLength={4} pattern="[A-Z0-9]{1,4}" title="1 to 4 capital letters or digits" {...text('invoicePrefix')} /></Field>
        </>}
      </div>
      {shop && <><Field label="Address"><Input maxLength={400} {...text('address')} /></Field><Field label="Terms printed on bills"><Input maxLength={500} {...text('invoiceTerms')} /></Field></>}
      <Button type="submit" busy={busy}>{label}</Button>
    </form>
  );
}
