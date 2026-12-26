/**
 * India's general insurers that can cover vehicles, without Acko.
 * Spellings match saved records: the work item insurer filter compares them exactly.
 */
export const PUBLIC_INSURERS = [
  'National Insurance', 'New India Assurance', 'Oriental Insurance', 'United India',
];

export const PRIVATE_INSURERS = [
  'Bajaj Allianz', 'Cholamandalam MS', 'Digit', 'Future Generali', 'HDFC Ergo',
  'ICICI Lombard', 'IFFCO Tokio', 'IndusInd General Insurance', 'Kiwi General', 'Kotak General', 'Kshema General',
  'Liberty General', 'Magma General', 'Navi General', 'Raheja QBE', 'Reliance General',
  'Royal Sundaram', 'SBI General', 'Shriram General', 'Tata AIG', 'Universal Sompo',
  'Zuno General',
];

export const GENERAL_INSURERS = [...PUBLIC_INSURERS, ...PRIVATE_INSURERS].sort();

const toOption = (v: string) => ({ value: v, label: v });

/** Dropdown options grouped by sector, with an optional catch-all choice at the end. */
export const insurerOptions = (other?: string) => [
  { label: 'Public Sector', options: PUBLIC_INSURERS.map(toOption) },
  { label: 'Private Sector', options: PRIVATE_INSURERS.map(toOption) },
  ...(other ? [toOption(other)] : []),
];
