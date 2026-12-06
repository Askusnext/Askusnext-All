import { api } from './api'
import { uploadDocument, type UploadedDoc } from './storage'
import { normMobile } from './validate'
import type { OfflineDoc } from './offline'

/** Offline journeys for health and term cover: nothing to do with a vehicle, so they have their own form. */
export type LifeType = 'health' | 'term'

export const MEMBERS = ['Self', 'Spouse', 'Son', 'Daughter', 'Father', 'Mother'] as const
export const CONDITIONS = ['None', 'Diabetes', 'Blood pressure', 'Heart condition', 'Thyroid', 'Asthma', 'Cancer (past or present)', 'Other']
export const SUM_INSURED = ['₹5 lakh', '₹10 lakh', '₹25 lakh', '₹50 lakh', '₹1 crore', '₹2 crore or more']
export const HEALTH_ADDONS = ['Maternity cover', 'OPD cover', 'Critical illness', 'Zero co-payment', 'No room-rent limit', 'Restore / refill benefit', 'Global cover', 'Wellness benefits']
export const INCOME = ['Below ₹5 lakh', '₹5 to 10 lakh', '₹10 to 25 lakh', '₹25 to 50 lakh', '₹50 lakh to 1 crore', 'Above ₹1 crore']
export const OCCUPATION = ['Salaried', 'Self-employed', 'Business owner', 'Professional', 'Homemaker', 'Other']
export const COVER_AMOUNT = ['₹50 lakh', '₹1 crore', '₹1.5 crore', '₹2 crore', '₹3 crore', '₹5 crore or more']
export const COVER_TILL = ['60', '65', '70', '75', '85', '99']
export const PAYOUT = ['Lump sum', 'Monthly income', 'Lump sum + monthly income']
export const PREMIUM_TERM = ['Pay for the full term', 'Limited pay (10 years)', 'Single pay']
export const RIDERS = ['Critical illness', 'Accidental death benefit', 'Waiver of premium', 'Terminal illness', 'Income benefit']
export const NOMINEES = ['Spouse', 'Child', 'Parent', 'Sibling', 'Other']

export type LifeForm = {
  // health
  members: string[]
  ages: Record<string, string>
  conditions: string[]
  tobacco: 'Yes' | 'No'
  sumInsured: string
  planType: 'Individual' | 'Family floater'
  roomType: string
  addons: string[]
  hasPolicy: 'Yes' | 'No'
  existingInsurer: string
  existingExpiry: string
  // term
  dob: string
  annualIncome: string
  occupation: string
  maritalStatus: string
  dependents: string
  coverAmount: string
  coverTill: string
  payout: string
  premiumTerm: string
  existingCover: 'Yes' | 'No'
  riders: string[]
  nomineeRelation: string
  // both
  name: string
  gender: 'Male' | 'Female' | ''
  mobile: string
  email: string
  address: string
  city: string
  pincode: string
  consent: boolean
}

export const emptyLife = (): LifeForm => ({
  members: ['Self'], ages: {}, conditions: [], tobacco: 'No', sumInsured: '', planType: 'Family floater', roomType: 'No preference', addons: [],
  hasPolicy: 'No', existingInsurer: '', existingExpiry: '',
  dob: '', annualIncome: '', occupation: '', maritalStatus: '', dependents: '0', coverAmount: '', coverTill: '', payout: 'Lump sum', premiumTerm: PREMIUM_TERM[0],
  existingCover: 'No', riders: [], nomineeRelation: '',
  name: '', gender: '', mobile: '', email: '', address: '', city: '', pincode: '', consent: false,
})

export const ageFromDob = (dob: string) => {
  const t = Date.parse(dob)
  return Number.isFinite(t) ? Math.floor((Date.now() - t) / (365.25 * 86400000)) : NaN
}

export const LIFE_STEPS: Record<LifeType, readonly string[]> = {
  health: ['Who to cover', 'Your cover', 'About you'],
  term: ['About you', 'Your cover', 'Nominee & contact'],
}

const contact = (f: LifeForm): string | null => {
  if (f.name.trim().length < 2 || !/^[\p{L}][\p{L} .'-]*$/u.test(f.name.trim())) return 'Enter your full name.'
  if (!f.gender) return 'Select your gender.'
  if (!/^[6-9]\d{9}$/.test(normMobile(f.mobile))) return 'Enter a valid 10-digit mobile number.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return 'Enter your email address.'
  if (f.city.trim().length < 2) return 'Enter your city.'
  if (!/^\d{6}$/.test(f.pincode.trim())) return 'Enter a valid 6-digit pincode.'
  return null
}

export function validateLife(type: LifeType, step: number, f: LifeForm): string | null {
  if (type === 'health') {
    if (step === 1) {
      if (!f.members.length) return 'Choose at least one person to cover.'
      for (const m of f.members) {
        const a = Number(f.ages[m])
        if (!f.ages[m] || !Number.isInteger(a) || a < 0 || a > 99) return `Enter a valid age for ${m === 'Self' ? 'yourself' : m.toLowerCase()}.`
      }
      if (!/^\d{6}$/.test(f.pincode.trim())) return 'Enter a valid 6-digit pincode.'
      return null
    }
    if (step === 2) return f.sumInsured ? null : 'Choose the sum insured you want.'
    if (step === 3) return contact(f) ?? (f.consent ? null : 'Please accept the declaration to continue.')
    return null
  }
  if (step === 1) {
    const age = ageFromDob(f.dob)
    if (!f.dob || !Number.isFinite(age)) return 'Enter your date of birth.'
    if (age < 18 || age > 65) return 'Term cover is available online for ages 18 to 65. Call us for other ages.'
    if (!f.annualIncome) return 'Choose your annual income.'
    if (!f.occupation) return 'Choose your occupation.'
    return null
  }
  if (step === 2) {
    if (!f.coverAmount) return 'Choose the cover amount you want.'
    if (!f.coverTill) return 'Choose the age you want cover until.'
    if (Number(f.coverTill) - ageFromDob(f.dob) < 5) return `Cover until ${f.coverTill} is too soon. Choose an older age.`
    return null
  }
  if (step === 3) return contact(f) ?? (f.nomineeRelation ? null : "Choose the nominee's relation to you.") ?? (f.consent ? null : 'Please accept the declaration to continue.')
  return null
}

export async function submitLifeRequest(type: LifeType, f: LifeForm, docs: OfflineDoc[]) {
  const requestId = crypto.randomUUID()
  const documents: (UploadedDoc & { kind: OfflineDoc['kind'] })[] = []
  for (const [i, d] of docs.entries()) documents.push({ ...(await uploadDocument(requestId, i, d.file)), kind: d.kind })
  const t = (v: string) => v.trim()
  const common = { dob: f.dob }
  const details = type === 'health'
    ? {
        ...common, members: f.members, memberAges: f.members.map((m) => `${m} ${f.ages[m]}`).join(', '), conditions: f.conditions, smoker: f.tobacco,
        sumInsured: f.sumInsured, planType: f.members.length > 1 ? f.planType : 'Individual', roomType: f.roomType,
        hasPolicy: f.hasPolicy, existingInsurer: f.hasPolicy === 'Yes' ? f.existingInsurer : '', existingExpiry: f.hasPolicy === 'Yes' ? f.existingExpiry : '',
      }
    : {
        ...common, smoker: f.tobacco, annualIncome: f.annualIncome, occupation: f.occupation, maritalStatus: f.maritalStatus, dependents: f.dependents,
        coverAmount: f.coverAmount, coverTill: f.coverTill, payout: f.payout, premiumTerm: f.premiumTerm, existingCover: f.existingCover,
        riders: f.riders, nomineeRelation: f.nomineeRelation,
      }
  await api.insurance.createOffline({
    id: requestId,
    vehicleType: type,
    applicant: { name: t(f.name), gender: f.gender, mobile: normMobile(f.mobile), email: t(f.email), address: t(f.address), city: t(f.city), pincode: t(f.pincode), onLoan: '', addressSource: 'manual' },
    vehicle: {},
    policy: {},
    plan: { insurers: [], addons: type === 'health' ? f.addons : [], preferredIdv: '', ayushPay: false, idvMode: '', exShowroom: '', accessoriesValue: '', details },
    documents,
  } as never)
  return requestId
}
