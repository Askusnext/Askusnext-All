/** The policy the insurer issued. Every field has to be filled before an insurance work item can be closed. */
export interface NewPolicy {
  insurer?: string;
  policyNumber?: string;
  coverType?: string;
  startDate?: string;
  expiryDate?: string;
  idv?: number;
  ncbPercent?: number;
  netPremium?: number;
  gst?: number;
  totalPremium?: number;
  internalNotes?: string;
}

/** What is still empty (Third Party has no IDV). Same rule as the server. */
export function missingNewPolicy(p?: NewPolicy | null): string[] {
  const v = p ?? {};
  const miss: string[] = [];
  const need: [keyof NewPolicy, string][] = [
    ['insurer', 'Insurer'], ['policyNumber', 'Policy number'], ['coverType', 'Cover type'], ['startDate', 'Start date'], ['expiryDate', 'Expiry date'],
    ['idv', 'IDV'], ['ncbPercent', 'NCB %'], ['netPremium', 'Net premium'], ['gst', 'GST'], ['totalPremium', 'Total premium'],
  ];
  for (const [k, label] of need) {
    if (k === 'idv' && v.coverType === 'Third Party') continue;
    if (v[k] == null || v[k] === '') miss.push(label);
  }
  if (!v.internalNotes?.trim()) miss.push('Internal notes');
  return miss;
}
