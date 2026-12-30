import { STAFF_KEYS, authFetch, authFileUrl } from './session';
import { putFile, trackUpload } from '../lib/uploadProgress';
import { fileMime } from '../lib/fileTypes';

/** Documents and photos of a work item. They go to private storage and are opened through short-lived links. */
export type WorkItemFileKind = 'Insurance' | 'RC' | 'Aadhaar' | 'PAN' | 'VehiclePhoto' | 'SalarySlip' | 'BankStatement' | 'ITR' | 'IncomeProof' | 'CardImage' | 'PremiumIntimation' | 'PremiumIntimationCustomer' | 'QuotationComparison' | 'QuotationCustomer' | 'PolicyCopy' | 'PaymentProof' | 'CashbackProof' | 'CommissionProof' | 'Other';

export const FILE_KIND_LABEL: Record<string, string> = {
  Insurance: 'Previous insurance copy', RC: 'RC', Aadhaar: 'Aadhaar', PAN: 'PAN', VehiclePhoto: 'Vehicle photo',
  SalarySlip: 'Salary slip', BankStatement: 'Bank statement', ITR: 'ITR', IncomeProof: 'Income proof', CardImage: 'Credit card photo',
  PremiumIntimation: 'Premium Intimation', PremiumIntimationCustomer: 'Premium Intimation (Customer)', QuotationComparison: 'Insurance quotations (Askus)', QuotationCustomer: 'Insurance quotations (Customer)',
  PolicyCopy: 'New policy copy (customer)', PaymentProof: 'Customer payment screenshot', CashbackProof: 'Customer cashback payment screenshot', CommissionProof: 'Referral commission payment screenshot', Other: 'Document',
};

/** An expired policy needs at least this many vehicle photos. */
export const MIN_EXPIRED_PHOTOS = 12;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function uploadWorkItemFile(ticketId: string, file: File, kind: WorkItemFileKind) {
  const contentType = fileMime(file);
  await trackUpload(file.name, async (onProgress) => {
    const { key, uploadUrl } = await authFetch<{ key: string; uploadUrl: string }>(STAFF_KEYS, `/tickets/${ticketId}/files/upload-url`,
      { method: 'POST', body: { kind, contentType, size: file.size } });
    await putFile(uploadUrl, file, contentType, onProgress, `Could not upload ${file.name}`);
    await authFetch(STAFF_KEYS, `/tickets/${ticketId}/files`, { method: 'POST', body: { kind, key, fileName: file.name, size: file.size } });
  });
}

export async function openWorkItemFile(ticketId: string, docId: string) {
  const { url } = await authFetch<{ url: string }>(STAFF_KEYS, `/tickets/${ticketId}/files/${docId}/url`);
  window.open(url, '_blank', 'noopener');
}

/** A link the customer can open without signing in (customer copies only); it works for 7 days. */
export async function customerShareLink(ticketId: string, docId: string) {
  return authFetch<{ url: string; expiresAt: string }>(STAFF_KEYS, `/tickets/${ticketId}/files/${docId}/customer-link`, { method: 'POST' });
}

/** The customer copy as a file, ready to attach to a message. */
export async function customerFile(ticketId: string, docId: string, fileName: string) {
  const local = await authFileUrl(STAFF_KEYS, `/tickets/${ticketId}/files/${docId}/customer-file`);
  try {
    const blob = await (await fetch(local)).blob();
    return new File([blob], fileName, { type: 'application/pdf' });
  } finally {
    URL.revokeObjectURL(local);
  }
}
