/** Plain constants for the offline flow (no Firebase imports, so server code can use them too). */
export type OfflineType = 'car' | 'bike' | 'auto' | 'commercial' | 'health' | 'term'
export type VehicleType = 'car' | 'bike' | 'auto' | 'commercial'
export const VEHICLE_TYPES: readonly VehicleType[] = ['car', 'bike', 'auto', 'commercial']
export const isVehicle = (t: OfflineType): t is VehicleType => (VEHICLE_TYPES as readonly string[]).includes(t)

/** "Up to" cashback, shown only where we actually offer it (car and bike). */
export const OFFLINE_CASHBACK: Partial<Record<OfflineType, number>> = { car: 500, bike: 300 }

/** Words and photos used around each offline journey. */
export const OFFLINE_META: Record<OfflineType, { title: string; noun: string; photo: string; promise: string }> = {
  car: { title: 'Car insurance', noun: 'car', photo: '/img/photos/car.webp', promise: 'Quotes from top insurers, arranged by our team' },
  bike: { title: 'Bike insurance', noun: 'bike', photo: '/img/photos/bike.webp', promise: 'Quotes from top insurers, arranged by our team' },
  auto: { title: 'Auto insurance', noun: 'auto-rickshaw', photo: '/img/photos/auto.webp', promise: 'Cover for your auto, with a quote arranged by our team' },
  commercial: { title: 'Commercial vehicle insurance', noun: 'commercial vehicle', photo: '/img/photos/commercial.webp', promise: 'Cover for your trucks and fleet, arranged by our team' },
  health: { title: 'Health insurance', noun: 'health cover', photo: '/img/photos/health.webp', promise: 'Plans compared for you by our health insurance team' },
  term: { title: 'Term insurance', noun: 'term cover', photo: '/img/photos/term.webp', promise: 'Life cover compared for you by our term insurance team' },
}

export const INSURERS = [
  'Acko General', 'Bajaj Allianz', 'Cholamandalam MS', 'Digit', 'Future Generali', 'HDFC ERGO', 'ICICI Lombard',
  'IFFCO Tokio', 'Kotak General', 'Liberty General', 'National Insurance', 'New India Assurance', 'Oriental Insurance',
  'Raheja QBE', 'Reliance General', 'Royal Sundaram', 'SBI General', 'Shriram General', 'Tata AIG', 'United India',
  'Universal Sompo', 'Zuno General', 'Other / not sure',
]
export const PREV_POLICY_TYPES = ['Comprehensive', 'Third Party', 'Own Damage only', 'Not sure']
export const NCB_OPTIONS = ['0%', '20%', '25%', '35%', '45%', '50%']
