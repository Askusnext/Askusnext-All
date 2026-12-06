import { api } from './api'
import { uploadDocument, type UploadedDoc } from './storage'
import { normMobile } from './validate'
import { describeReg } from './vehicle'

export { INSURERS, NCB_OPTIONS, OFFLINE_CASHBACK, OFFLINE_META, PREV_POLICY_TYPES, VEHICLE_TYPES, isVehicle, type OfflineType, type VehicleType } from './offlineConsts'
import type { OfflineType, VehicleType } from './offlineConsts'

export type OfflineForm = {
  // step 1: vehicle number
  regNumber: string
  isNew: boolean
  // step 2: vehicle + previous policy
  makeModel: string
  variant: string
  /** Auto and commercial vehicles: what the vehicle is used for, its weight, permit and seats. */
  category: string
  gvw: string
  permit: string
  seats: string
  fuel: string
  registrationDate: string
  manufactureMonth: string
  policyType: 'Comprehensive' | 'Third Party' | 'Limited Third Party'
  expiredOver90: 'Yes' | 'No'
  prevPolicyType: string
  prevInsurer: string
  prevExpiry: string
  claimMade: 'Yes' | 'No'
  ncb: string
  ownerType: 'Individual' | 'Corporate'
  ownershipChanged: 'Yes' | 'No'
  // quotes step (what the customer would like us to quote)
  insurers: string[]
  addons: string[]
  idv: string
  /** IDV calculator inputs, sent to the team with the request. */
  exShowroom: string
  accessoriesValue: string
  idvMode: 'calc' | 'direct'
  ayushPay: boolean
  // owner (proposal form)
  name: string
  gender: 'Male' | 'Female' | ''
  mobile: string
  email: string
  address: string
  city: string
  pincode: string
  onLoan: 'Yes' | 'No'
  /** Where the address came from: read from the RC, a new address the customer typed, or typed with no RC address found. */
  addressSource: 'rc' | 'new' | 'manual'
  // step 4
  consent: boolean
}

export const emptyForm = (): OfflineForm => ({
  regNumber: '', isNew: false,
  makeModel: '', variant: '', category: '', gvw: '', permit: '', seats: '', fuel: 'Petrol', registrationDate: '', manufactureMonth: '',
  policyType: 'Comprehensive', expiredOver90: 'No', prevPolicyType: '', prevInsurer: '', prevExpiry: '',
  claimMade: 'No', ncb: '0%', ownerType: 'Individual', ownershipChanged: 'No',
  insurers: [], addons: [], idv: '', exShowroom: '', accessoriesValue: '', idvMode: 'calc', ayushPay: false,
  name: '', gender: '', mobile: '', email: '', address: '', city: '', pincode: '', onLoan: 'No', addressSource: 'manual',
  consent: false,
})

export const normReg = (v: string) => v.toUpperCase().replace(/[\s-]/g, '')
/** Standard (KA12S2367 / KA12AB1234) and Bharat series (22BH1234AA) registration numbers. */
export const validReg = (v: string) => /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(v) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(v)

export function validateStep(step: number, f: OfflineForm, type: OfflineType = 'car'): string | null {
  const today = new Date().toISOString().slice(0, 10)
  if (step === 1) {
    if (f.isNew) return null
    const r = describeReg(f.regNumber)
    if (!r.ok && r.hint.includes('state code')) return r.hint
    return validReg(normReg(f.regNumber)) ? null : 'Enter a valid registration number (for example KA12S 2367).'
  }
  if (step === 2) {
    if (f.makeModel.trim().length < 2) return 'Enter the vehicle make and model.'
    if ((type === 'commercial' || type === 'auto') && !f.category) return type === 'auto' ? 'Choose how the auto is used.' : 'Choose the vehicle category.'
    if (!f.isNew) {
      if (!f.registrationDate || f.registrationDate > today) return 'Enter the registration date.'
      if (!f.manufactureMonth) return 'Enter the manufacturing month.'
      if (!f.prevPolicyType) return 'Select the previous policy type.'
      if (!f.prevInsurer) return 'Select the previous insurer.'
      if (!f.prevExpiry) return 'Enter the existing policy expiry date.'
    }
    return null
  }
  if (step === 3) {
    if (f.policyType === 'Comprehensive' && !(Number(f.idv) >= 10000)) return 'Work out your IDV with the calculator, or enter the IDV you want.'
    if (f.name.trim().length < 2 || !/^[\p{L}][\p{L} .'-]*$/u.test(f.name.trim())) return "Enter the owner's full name as on the RC."
    if (!f.gender) return "Select the owner's gender."
    if (!/^[6-9]\d{9}$/.test(normMobile(f.mobile))) return 'Enter a valid 10-digit mobile number.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return 'Enter your email address.'
    if (f.address.trim().length < 5) return 'Enter the address for communication.'
    if (f.city.trim().length < 2) return 'Enter the city.'
    if (!/^\d{6}$/.test(f.pincode.trim())) return 'Enter a valid 6-digit pincode.'
    if (!f.consent) return 'Please accept the declaration to continue.'
    return null
  }
  return null
}

export type OfflineDoc = { kind: 'rc' | 'policy' | 'id' | 'income' | 'medical'; file: File }

export async function submitOfflineRequest(type: VehicleType, f: OfflineForm, docs: OfflineDoc[]) {
  const requestId = crypto.randomUUID()
  const documents: (UploadedDoc & { kind: OfflineDoc['kind'] })[] = []
  for (const [i, d] of docs.entries()) documents.push({ ...(await uploadDocument(requestId, i, d.file)), kind: d.kind })
  const t = (v: string) => v.trim()
  await api.insurance.createOffline({
    id: requestId,
    vehicleType: type,
    applicant: {
      name: t(f.name), gender: f.gender, mobile: normMobile(f.mobile), email: t(f.email),
      address: t(f.address), city: t(f.city), pincode: t(f.pincode), onLoan: f.onLoan, addressSource: f.addressSource,
    },
    vehicle: {
      isNew: f.isNew, regNumber: f.isNew ? '' : normReg(f.regNumber), makeModel: t(f.makeModel), variant: t(f.variant),
      fuel: f.fuel, registrationDate: f.registrationDate, manufactureMonth: f.manufactureMonth,
      category: f.category, gvw: t(f.gvw), permit: f.permit, seats: f.seats,
    },
    policy: {
      policyType: f.policyType, expiredOver90: f.expiredOver90, prevPolicyType: f.prevPolicyType,
      prevInsurer: f.prevInsurer, prevExpiry: f.prevExpiry, claimMade: f.claimMade, ncb: f.ncb,
      ownerType: f.ownerType, ownershipChanged: f.ownershipChanged,
    },
    plan: {
      insurers: f.insurers, addons: f.addons, preferredIdv: f.idv.trim(), ayushPay: f.ayushPay,
      idvMode: f.policyType === 'Comprehensive' ? f.idvMode : '', exShowroom: f.idvMode === 'calc' ? f.exShowroom : '', accessoriesValue: f.idvMode === 'calc' ? f.accessoriesValue : '',
    },
    documents,
  })
  return requestId
}

export const ADDON_OPTIONS = ['Zero Depreciation', '24x7 Roadside Assistance', 'Engine Protection Cover', 'Consumables', 'Personal Accident Cover']

/** Add-ons offered for each kind of vehicle. */
export const ADDONS_BY: Record<VehicleType, string[]> = {
  car: ADDON_OPTIONS,
  bike: ADDON_OPTIONS,
  auto: ['Zero Depreciation', '24x7 Roadside Assistance', 'Legal Liability to Paid Driver', 'Personal Accident Cover'],
  commercial: ['Legal Liability to Paid Driver', 'Personal Accident Cover', 'Zero Depreciation', '24x7 Roadside Assistance', 'Geographical Extension'],
}

/** Choices for the extra vehicle details of autos and commercial vehicles. */
export const AUTO_USES = ['Passenger auto-rickshaw', 'Goods auto (loader)', 'E-rickshaw (passenger)', 'E-rickshaw (goods)']
export const COMMERCIAL_CATEGORIES = ['Goods truck', 'Tipper', 'Tanker', 'Trailer / tractor', 'Mini truck / pickup', 'Taxi / cab', 'Bus / school bus', 'Ambulance / other']
export const PERMITS = ['Local', 'State', 'National', 'Not sure']
export const GVW_OPTIONS = ['Up to 3,500 kg', '3,501 to 7,500 kg', '7,501 to 12,000 kg', '12,001 to 20,000 kg', '20,001 to 40,000 kg', 'Above 40,000 kg']
