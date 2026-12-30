import { STAFF_KEYS, authFetch, authFileUrl } from './session';

/** Office petty cash ledger: cash received (top-up, reimbursement) or spent (stationery, tea, conveyance...). */
export type PettyCashType = 'IN' | 'OUT';

export interface PettyCashEntry {
  id: string;
  entryDate: string;
  type: PettyCashType;
  amount: number;
  category: string;
  employeeId: string | null;
  employeeName: string | null;
  party: string | null;
  remarks: string | null;
  receiptFileName: string | null;
  receiptMimeType: string | null;
  hasReceipt: boolean;
  createdById: string;
  createdByName: string;
  updatedById: string | null;
  updatedByName: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
  runningBalance: number;
}

export interface PettyCashSummary {
  totalIn: number;
  totalOut: number;
  balance: number;
}

export interface PettyCashListing {
  entries: PettyCashEntry[];
  summary: PettyCashSummary;
}

export interface PettyCashFilters {
  from?: string;
  to?: string;
  type?: PettyCashType;
}

export interface PettyCashInput {
  entryDate: string;
  type: PettyCashType;
  amount: number;
  category: string;
  employeeId: string;
  party?: string;
  remarks?: string;
}

export const PETTY_CASH_CATEGORIES = ['Stationery', 'Tea / Snacks', 'Conveyance', 'Courier', 'Maintenance', 'Printing', 'Top-up', 'Reimbursement', 'Insurance Cash', 'Miscellaneous', 'Other'];

export const RECEIPT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.xls,.xlsx';
export const MAX_RECEIPT_MB = 10;

/** Checked again by the server; this only saves a wasted upload. */
export function checkReceipt(file: File): string | null {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  if (!['pdf', 'jpg', 'jpeg', 'png', 'webp', 'xls', 'xlsx'].includes(ext)) return 'Only PDF, JPG, PNG, WEBP and Excel receipts can be attached.';
  if (file.size > MAX_RECEIPT_MB * 1024 * 1024) return `${file.name} is larger than ${MAX_RECEIPT_MB} MB.`;
  return null;
}

const q = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1]))).toString();
  return s ? `?${s}` : '';
};

const toForm = (input: Partial<PettyCashInput>, file?: File | null, removeReceipt?: boolean) => {
  const form = new FormData();
  if (input.entryDate) form.append('entryDate', input.entryDate);
  if (input.type) form.append('type', input.type);
  if (input.amount !== undefined) form.append('amount', String(input.amount));
  if (input.category) form.append('category', input.category);
  if (input.employeeId) form.append('employeeId', input.employeeId);
  if (input.party) form.append('party', input.party);
  if (input.remarks) form.append('remarks', input.remarks);
  if (file) form.append('file', file);
  if (removeReceipt) form.append('removeReceipt', 'true');
  return form;
};

export const pettyCashApi = {
  staff: () => authFetch<{ id: string; name: string }[]>(STAFF_KEYS, '/petty-cash/staff'),

  list: (filters: PettyCashFilters = {}) =>
    authFetch<PettyCashListing>(STAFF_KEYS, `/petty-cash/entries${q({ from: filters.from, to: filters.to, type: filters.type })}`),

  create: (input: PettyCashInput, file?: File | null) =>
    authFetch<PettyCashEntry>(STAFF_KEYS, '/petty-cash/entries', { method: 'POST', body: toForm(input, file), isFormData: true }),

  update: (id: string, input: Partial<PettyCashInput>, file?: File | null, removeReceipt?: boolean) =>
    authFetch<PettyCashEntry>(STAFF_KEYS, `/petty-cash/entries/${id}`, { method: 'PATCH', body: toForm(input, file, removeReceipt), isFormData: true }),

  remove: (id: string) => authFetch(STAFF_KEYS, `/petty-cash/entries/${id}`, { method: 'DELETE' }),

  /** A temporary in-page link to the receipt (revoke it when done). */
  receiptUrl: (id: string) => authFileUrl(STAFF_KEYS, `/petty-cash/entries/${id}/receipt`),
};

export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
