/**
 * Staff API client for the central AskUs API (NestJS + PostgreSQL).
 */
import { putFile, trackUpload } from '../lib/uploadProgress';
import { fileMime } from '../lib/fileTypes';
import type { EditBase, PolicySummary, VehicleTicket,
  Ticket, DashboardKPIs, PartnerPerformance, PaginatedResponse, AuthResponse, User, PremiumIntimationData, PremiumIntimationInput,
  QuotationComparisonData, CollectionReport, ReferralReport, PartnerEarnings, StaffPerformance, CompanyPerformance, CompanyEntry, CompanyEntryInput,
} from '../types';
import { BASE, STAFF_KEYS, authFetch, requestOtp, signInWithOtp, type OtherContact } from './session';
import type { Me } from './session';
import type { Cashback } from '../components/askClose';

// The code was valid but the person has no staff role yet. Carries the short-lived token (in memory
// only, never stored) so they can submit an access request for an Admin to review.
export class NotStaffError extends Error {
  constructor(readonly token: string, readonly me: Me) {
    super('This account does not have staff access');
  }
}

async function bearerJson<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error((Array.isArray(err.message) ? err.message.join(', ') : err.message) || 'Request failed');
  }
  return res.json() as Promise<T>;
}

export const accessRequestApi = {
  /** Optional Aadhaar image: signed upload straight to private storage, then its key goes with the request. */
  async uploadAadhaar(token: string, file: File): Promise<string> {
    return trackUpload(file.name, async (onProgress) => {
      const { key, uploadUrl } = await bearerJson<{ key: string; uploadUrl: string }>(
        token, '/users/access-request/aadhaar-upload-url', { contentType: fileMime(file), size: file.size },
      );
      await putFile(uploadUrl, file, fileMime(file), onProgress, 'Aadhaar upload failed. Please try again.');
      return key;
    });
  },
  submit: (token: string, body: { firstName: string; lastName: string; email?: string; mobile?: string; aadhaarKey?: string }) =>
    bearerJson<User>(token, '/users/access-request', body),
};

// Customers sign in through the portal; the staff app only admits staff roles.
function toStaffAuth(token: string, me: Me): AuthResponse {
  if (me.role === 'Customer') {
    localStorage.removeItem(STAFF_KEYS.access);
    localStorage.removeItem(STAFF_KEYS.refresh);
    localStorage.removeItem(`${STAFF_KEYS.access}_exp`);
    throw new NotStaffError(token, me);
  }
  return {
    token,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    user: { id: me.id, name: me.name, email: me.email ?? undefined, mobile: me.mobile ?? '', role: me.role, permissions: me.permissions ?? [], branchId: me.branchId },
  };
}

const request = <T>(method: string, endpoint: string, body?: unknown, isFormData = false) =>
  authFetch<T>(STAFF_KEYS, endpoint, { method, body, isFormData });
const get  = <T>(ep: string)                   => request<T>('GET',    ep);
const post = <T>(ep: string, b: unknown)       => request<T>('POST',   ep, b);
const put  = <T>(ep: string, b: unknown)       => request<T>('PUT',    ep, b);
const del  = <T>(ep: string)                   => request<T>('DELETE', ep);

export type KBArticle = {
  id: string;
  title: string;
  slug: string;
  category: 'O2Taxi' | 'AlphaaInsurance' | 'AlphaaLoans' | 'General';
  body: string;
  published: boolean;
  createdAt: string;
  updatedAt: string;
};

// ── Auth (passwordless: OTP to mobile or email) ───────────────────────────────
export const apiClient = {
  requestOtp: (identifier: string, otherIdentifier?: string, channel?: 'whatsapp') => requestOtp(identifier, 'staff', otherIdentifier, channel),

  verifyOtp: async (identifier: string, code: string, other?: OtherContact): Promise<AuthResponse> => {
    const { token, me } = await signInWithOtp(STAFF_KEYS, identifier, code, other);
    return toStaffAuth(token, me);
  },


  // ── Dashboard ──────────────────────────────────────────────────────────────
  /** `userId` narrows the dashboard to one person's work items; the server checks who may ask for whom. */
  getKPIs: (userId?: string) =>
    get<DashboardKPIs>(`/dashboard/kpis${userId ? `?userId=${userId}` : ''}`),

  getExpiryAlerts: (days = 60, userId?: string) =>
    get<Ticket[]>(`/dashboard/expiry-alerts?days=${days}${userId ? `&userId=${userId}` : ''}`),

  getMonthlyData: (userId?: string) =>
    get<{ month: string; tickets: number; premium: number }[]>(`/dashboard/monthly${userId ? `?userId=${userId}` : ''}`),

  /** The reports' `period` is YYYY-MM or two dates (see lib/period). Payments collected and pending by person: this month when left out. */
  getCollections: (period?: string, userId?: string) => {
    const q = new URLSearchParams({ ...(period ? { month: period } : {}), ...(userId ? { userId } : {}) }).toString();
    return get<CollectionReport>(`/dashboard/collections${q ? `?${q}` : ''}`);
  },

  /** What each employee and partner did in a period: an Admin's team, or everyone. */
  getStaffPerformance: (period: string) => get<StaffPerformance>(`/dashboard/staff-performance?month=${period}`),

  /** What the company earned and spent in a period. Super Admin only. */
  getCompanyPerformance: (period: string) => get<CompanyPerformance>(`/company-performance?month=${period}`),
  addCompanyEntry: (entry: CompanyEntryInput) => post<CompanyEntry>('/company-performance/entries', entry),
  updateCompanyEntry: (id: string, entry: CompanyEntryInput) => put<CompanyEntry>(`/company-performance/entries/${id}`, entry),
  deleteCompanyEntry: (id: string) => del<{ ok: boolean }>(`/company-performance/entries/${id}`),

  /** The referral bonus by vehicle, as shared with partners. */
  getPartnerEarnings: () => get<PartnerEarnings>('/partner-earnings'),

  /** Referral commissions by partner. With a period, only what was paid in it counts as paid. */
  getReferralCommissions: (period?: string) => get<ReferralReport>(`/dashboard/referral-commissions${period ? `?month=${period}` : ''}`),

  /** An Askus Partner's targets, achievement and earnings this month. */
  getPartnerPerformance: (userId?: string) =>
    get<PartnerPerformance>(`/dashboard/partner${userId ? `?userId=${userId}` : ''}`),

  /** The people an Admin may choose on the dashboard. */
  getDashboardUsers: () => get<{ id: string; name: string; role: string; partnerCategory?: string | null }[]>('/dashboard/users'),

  // ── Tickets ────────────────────────────────────────────────────────────────
  getTickets: (params: {
    search?: string; status?: string; priority?: string;
    insurer?: string; ticketType?: string; excludeType?: string; createdById?: string; assignedToId?: string; page?: number; pageSize?: number; drafts?: boolean; activityDate?: string; hideClosed?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params.search)   q.set('search',   params.search);
    if (params.status)   q.set('status',   params.status);
    if (params.priority) q.set('priority', params.priority);
    if (params.insurer)  q.set('insurer',  params.insurer);
    if (params.excludeType) q.set('excludeType', params.excludeType);
    if (params.ticketType) q.set('ticketType', params.ticketType);
    if (params.createdById) q.set('createdById', params.createdById);
    if (params.assignedToId) q.set('assignedToId', params.assignedToId);
    if (params.page)     q.set('page',     String(params.page));
    if (params.pageSize) q.set('pageSize', String(params.pageSize));
    if (params.drafts)   q.set('drafts',   'true');
    if (params.activityDate) q.set('activityDate', params.activityDate);
    if (params.hideClosed) q.set('hideClosed', 'true');
    return get<PaginatedResponse<Ticket>>(`/tickets?${q.toString()}`);
  },

  /** The newest insurance work item on this vehicle number, if any: opened when recent, otherwise used to fill in a new one. */
  vehicleCheck: (regNo: string) =>
    get<VehicleTicket | null>(`/tickets/vehicle-check?regNo=${encodeURIComponent(regNo)}`),

  /** Every insurance work item of a vehicle, the one with the policy in force first. */
  policyLookup: (regNo: string) =>
    get<PolicySummary[]>(`/tickets/policy-lookup?regNo=${encodeURIComponent(regNo)}`),

  discardDraft: (id: string) =>
    del<void>(`/tickets/${id}/draft`),

  getTicketById: (id: string) =>
    get<Ticket | null>(`/tickets/${id}`),

  createTicket: (data: Partial<Ticket>) =>
    post<Ticket>('/tickets', data),

  updateTicket: (id: string, data: Partial<Ticket> & EditBase) =>
    put<Ticket>(`/tickets/${id}`, data),

  updateTicketStatus: (id: string, status: string, note?: string, cashback?: Cashback, renewalDate?: string) =>
    put<void>(`/tickets/${id}/status`, { status, note, cashback, renewalDate }),

  updatePayment: (id: string, paymentData: Partial<Ticket['payment']> & { reason?: string }) =>
    put<void>(`/tickets/${id}/payment`, paymentData),
  addReceipt: (id: string, receipt: { amount: number; receivedOn: string; mode?: string }) =>
    post<void>(`/tickets/${id}/payment/receipts`, receipt),
  cancelReceipt: (id: string, receiptId: string, reason: string) =>
    put<void>(`/tickets/${id}/payment/receipts/${receiptId}/cancel`, { reason }),

  // ── Cashfree online payments ─────────────────────────────────────────────
  createPaymentOrder: (ticketId: string) =>
    post<{ orderId: string; paymentSessionId: string; env: string; amount: number }>(
      '/payments/create-order', { ticketId }),

  verifyPaymentOrder: (ticketId: string, orderId: string) =>
    post<{ orderStatus: string; paymentStatus: string }>(
      '/payments/verify', { ticketId, orderId }),

  addComment: (id: string, note: string) =>
    post<void>(`/tickets/${id}/comment`, { note }),

  uploadDocument: async (id: string, file: File, type: string): Promise<void> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('type', type);
    await request<void>('POST', `/tickets/${id}/documents`, formData, true);
  },

  deleteDocument: (ticketId: string, docId: string) =>
    del<void>(`/tickets/${ticketId}/documents/${docId}`),

  getPremiumIntimation: (ticketId: string) =>
    get<PremiumIntimationData | null>(`/tickets/${ticketId}/premium-intimation`),

  savePremiumIntimation: (ticketId: string, data: PremiumIntimationInput) =>
    put<{ message: string; data: PremiumIntimationData; documentId: string; customerDocumentId?: string }>(`/tickets/${ticketId}/premium-intimation`, data),

  saveQuotationComparison: (ticketId: string, data: QuotationComparisonData & Omit<EditBase, 'seen'>) =>
    put<{ message: string; data: QuotationComparisonData; customerDocumentId?: string }>(`/tickets/${ticketId}/quotation-comparison`, data),

  /** Tells the Admin above; `missed` are the people no message could be sent to. */
  escalateTicket: (ticketId: string, reason: string) =>
    post<{ told: string[]; missed: string[] }>(`/tickets/${ticketId}/escalate`, { reason }),

  // ── Users ──────────────────────────────────────────────────────────────────
  getUsers: () =>
    get<User[]>('/users'),

  createUser: (data: { name: string; email: string; mobile: string; role: string; aadhaarKey: string; aadhaarBackKey: string; panNumber: string; panKey: string; panBackKey: string; permissions?: string[]; partnerCategory?: string; experienceYears?: number }) =>
    post<User>('/users', data),

  getAadhaarUploadUrl: (contentType: string, size: number) =>
    post<{ key: string; uploadUrl: string }>('/users/aadhaar-upload-url', { contentType, size }),

  getPanUploadUrl: (contentType: string, size: number) =>
    post<{ key: string; uploadUrl: string }>('/users/pan-upload-url', { contentType, size }),

  getPan: (id: string) =>
    get<{ panNumber: string | null; url: string | null; backUrl: string | null }>(`/users/${id}/pan`),

  updatePan: (id: string, data: { panNumber?: string; panKey?: string; panBackKey?: string }) =>
    put<User>(`/users/${id}/pan`, data),

  deletePan: (id: string) =>
    del<User>(`/users/${id}/pan`),

  getAadhaarUrl: (id: string) =>
    get<{ url: string }>(`/users/${id}/aadhaar`),

  getAadhaarUrls: (id: string) =>
    get<{ frontUrl: string; backUrl: string | null }>(`/users/${id}/aadhaar`),

  setUserPermissions: (id: string, permissions: string[]) =>
    put<User>(`/users/${id}/permissions`, { permissions }),


  updateUser: (id: string, data: { firstName?: string; lastName?: string; age?: number | null; email?: string; mobile?: string; role?: string; aadhaarKey?: string; aadhaarBackKey?: string; partnerCategory?: string; experienceYears?: number }) =>
    put<User>(`/users/${id}`, data),

  deleteUser: (id: string) =>
    del<void>(`/users/${id}`),

  approveUser: (id: string, data: { role?: string; permissions?: string[] } = {}) =>
    post<User>(`/users/${id}/approve`, data),

  rejectUser: (id: string) =>
    post<User>(`/users/${id}/reject`, {}),

  // ── Timesheet ──────────────────────────────────────────────────────────────
  getTimesheet: (weekStart?: string) => {
    const q = weekStart ? `?weekStart=${weekStart}` : '';
    return get<unknown[]>(`/timesheet${q}`);
  },

  saveTimesheet: (weekStart: string, entries: { date: string; status: string; hours: number }[]) =>
    post<unknown>('/timesheet', { weekStart, entries }),

  /** The whole team for one week (one row per staff member, with that week's entries). */
  getTimesheetWeek: (weekStart: string) =>
    get<{
      userId: string; employeeName: string; employeeId: string; role: 'Admin' | 'Employee' | 'Agent';
      sheetId: string | null; entries: { date: string; status: string; hours: number }[];
    }[]>(`/timesheet/week?weekStart=${weekStart}`),

  /** Record a week of attendance for another staff member (admin / employee). */
  saveTimesheetFor: (userId: string, weekStart: string, entries: { date: string; status: string; hours: number }[]) =>
    post<unknown>(`/timesheet/for/${userId}`, { weekStart, entries }),

  // ── Knowledge base (Admin authoring) ────────────────────────────────────────
  getAllArticles: () =>
    get<KBArticle[]>('/kb/admin/all'),

  createArticle: (data: { title: string; category: string; body: string; published?: boolean }) =>
    post<KBArticle>('/kb', data),

  updateArticle: (id: string, data: Partial<{ title: string; category: string; body: string; published: boolean }>) =>
    put<KBArticle>(`/kb/${id}`, data),

  deleteArticle: (id: string) =>
    del<void>(`/kb/${id}`),
};

export default apiClient;
