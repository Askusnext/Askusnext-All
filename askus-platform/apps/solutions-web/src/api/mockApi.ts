import { paymentBalance, receiptsOf } from '../lib/paymentBalance';
import dayjs from 'dayjs';
import { calcQuote } from '../lib/quotes';
import { fileMime } from '../lib/fileTypes';
import { putFile, trackUpload } from '../lib/uploadProgress';
import { policyExpiry } from '../lib/policyExpiry';
import type { EditBase, PolicySummary, VehicleTicket, Ticket, DashboardKPIs, PaginatedResponse, User, UserRole, OTPResponse, AuthResponse, TicketStatus, Priority, PolicyType, InsuranceStatus, PaymentStatus, PremiumIntimationData, PremiumIntimationInput, QuotationComparisonData } from '../types';
import { apiClient } from './api';
import type { OtherContact } from './session';
import { computePremiumIntimationTotals } from '../lib/premiumIntimation';

// ── Feature flag: use real backend when VITE_API_BASE_URL is set ──────────────
export const USE_REAL_API = Boolean(process.env.NEXT_PUBLIC_API_BASE_URL);

const delay = (ms = 400) => new Promise(r => setTimeout(r, ms));

// ── Access policy ─────────────────────────────────────────────────────────────
// Only company email accounts may sign in to Askus Next Global Solutions Private Limited.
export const ALLOWED_EMAIL_DOMAIN = 'askussolutions.in';
export const isAllowedEmail = (email: string): boolean =>
  email.trim().toLowerCase().endsWith('@' + ALLOWED_EMAIL_DOMAIN);

// ── Users (3 roles) ───────────────────────────────────────────────────────────
// Login credentials (account tab) — @askussolutions.in only:
//   rajesh@askussolutions.in    / Askus@2026  → Admin (super admin)
//   employee@askussolutions.in  / Askus@2026  → Employee
//   agent@askussolutions.in     / Askus@2026  → Agent
// Mobile OTP: any 6-digit code works

export const MOCK_USERS: Record<string, User> = {
  admin: {
    id: 'user-001', name: 'Rajesh', mobile: '+919800000001',
    email: 'rajesh@askussolutions.in', role: 'SuperAdmin', branchId: 'branch-001',
  },
  employee: {
    id: 'user-002', name: 'Employee', mobile: '+919800000002',
    email: 'employee@askussolutions.in', role: 'Employee', branchId: 'branch-001',
  },
  agent: {
    id: 'user-003', name: 'Agent', mobile: '+919800000003',
    email: 'agent@askussolutions.in', role: 'Agent', branchId: 'branch-001',
  },
};

// Default for OTP login
export const MOCK_USER = MOCK_USERS.admin;

// ── Managed users (User Management) ───────────────────────────────────────────
// Admin-managed directory. Persisted to localStorage in mock mode so it survives
// reloads; delegates to the real backend when VITE_API_BASE_URL is configured.
export const SUPER_ADMIN_EMAIL = 'rajesh@askussolutions.in';

export interface ManagedUser extends User {
  isActive: boolean;
  createdAt: string;
  password?: string;
  /** Demo (mock) mode only; with the API the full number is fetched on demand. */
  panNumber?: string;
}

const USERS_STORAGE_KEY = 'tms_managed_users';

function seedManagedUsers(): ManagedUser[] {
  return Object.values(MOCK_USERS).map((u, i) => ({
    ...u,
    isActive: true,
    createdAt: new Date(Date.now() - i * 86400000).toISOString(),
    password: 'Askus@2026',
  }));
}

function loadManagedUsers(): ManagedUser[] {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as ManagedUser[];
  } catch { /* ignore */ }
  const seeded = seedManagedUsers();
  localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(seeded));
  return seeded;
}

function saveManagedUsers(list: ManagedUser[]): void {
  localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(list));
}

const stripPassword = (u: ManagedUser): ManagedUser => ({ ...u, password: undefined });

async function uploadToStorage(file: File, getUrl: (type: string, size: number) => Promise<{ key: string; uploadUrl: string }>, label: string) {
  return trackUpload(file.name, async (onProgress) => {
    const { key, uploadUrl } = await getUrl(fileMime(file), file.size);
    await putFile(uploadUrl, file, fileMime(file), onProgress, `${label} upload failed`);
    return key;
  });
}

const maskPan = (n: string) => `${n.slice(0, 2)}******${n.slice(-2)}`;

export const userApi = {
  list: async (): Promise<ManagedUser[]> => {
    if (USE_REAL_API) {
      const users = await apiClient.getUsers();
      return users.map(u => ({ ...u, isActive: u.approvalStatus !== 'PENDING', createdAt: new Date().toISOString() }));
    }
    await delay(200);
    return loadManagedUsers().map(stripPassword);
  },

  create: async (data: { name: string; email: string; mobile: string; role: UserRole; aadhaar?: File; aadhaarBack?: File; panNumber?: string; panImage?: File; panBackImage?: File; permissions?: string[]; password?: string; partnerCategory?: string; experienceYears?: number }): Promise<ManagedUser> => {
    if (USE_REAL_API) {
      const aadhaarKey = data.aadhaar ? await uploadToStorage(data.aadhaar, apiClient.getAadhaarUploadUrl, 'Aadhaar front') : undefined;
      const aadhaarBackKey = data.aadhaarBack ? await uploadToStorage(data.aadhaarBack, apiClient.getAadhaarUploadUrl, 'Aadhaar back') : undefined;
      const panKey = data.panImage ? await uploadToStorage(data.panImage, apiClient.getPanUploadUrl, 'PAN front') : undefined;
      const panBackKey = data.panBackImage ? await uploadToStorage(data.panBackImage, apiClient.getPanUploadUrl, 'PAN back') : undefined;
      const u = await apiClient.createUser({ name: data.name, email: data.email, mobile: data.mobile, role: data.role, aadhaarKey, aadhaarBackKey, panNumber: data.panNumber || undefined, panKey, panBackKey, permissions: data.permissions, partnerCategory: data.partnerCategory, experienceYears: data.experienceYears });
      return { ...u, isActive: u.approvalStatus !== 'PENDING', createdAt: new Date().toISOString() };
    }
    await delay(300);
    const list = loadManagedUsers();
    if (list.some(u => u.email.toLowerCase() === data.email.toLowerCase())) {
      throw new Error('A user with this email already exists');
    }
    const user: ManagedUser = {
      id: 'user-' + Date.now(),
      name: data.name.trim(),
      email: data.email.trim().toLowerCase(),
      mobile: data.mobile.startsWith('+91') ? data.mobile : '+91' + data.mobile,
      role: data.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL ? 'SuperAdmin' : data.role,
      permissions: data.role === 'Admin' ? [] : data.permissions ?? [],
      hasAadhaar: !!data.aadhaar && !!data.aadhaarBack,
      hasPan: !!data.panImage && !!data.panBackImage,
      panNumber: data.panNumber.trim().toUpperCase(),
      panMasked: maskPan(data.panNumber.trim().toUpperCase()),
      branchId: 'branch-001',
      isActive: true,
      createdAt: new Date().toISOString(),
      password: data.password,
    };
    list.push(user);
    saveManagedUsers(list);
    return stripPassword(user);
  },

  update: async (id: string, data: { firstName: string; lastName: string; age: number | null; email: string; mobile: string; role?: UserRole; aadhaar?: File; aadhaarBack?: File; partnerCategory?: string; experienceYears?: number }): Promise<ManagedUser> => {
    if (USE_REAL_API) {
      const { aadhaar, aadhaarBack, ...fields } = data;
      const aadhaarKey = aadhaar ? await uploadToStorage(aadhaar, apiClient.getAadhaarUploadUrl, 'Aadhaar front') : undefined;
      const aadhaarBackKey = aadhaarBack ? await uploadToStorage(aadhaarBack, apiClient.getAadhaarUploadUrl, 'Aadhaar back') : undefined;
      const u = await apiClient.updateUser(id, { ...fields, aadhaarKey, aadhaarBackKey });
      return { ...u, isActive: true, createdAt: new Date().toISOString() };
    }
    await delay(300);
    const list = loadManagedUsers();
    const idx = list.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User not found');
    // Super admin is always Admin and cannot be demoted.
    const isSuperAdmin = list[idx].email.toLowerCase() === SUPER_ADMIN_EMAIL;
    list[idx] = {
      ...list[idx],
      name: `${data.firstName} ${data.lastName}`,
      firstName: data.firstName,
      lastName: data.lastName,
      age: data.age,
      email: data.email.toLowerCase(),
      mobile: data.mobile
        ? (data.mobile.startsWith('+91') ? data.mobile : '+91' + data.mobile)
        : list[idx].mobile,
      role: isSuperAdmin ? 'SuperAdmin' : (data.role ?? list[idx].role),
    };
    saveManagedUsers(list);
    return stripPassword(list[idx]);
  },

  setPermissions: async (id: string, permissions: string[]): Promise<void> => {
    if (USE_REAL_API) {
      await apiClient.setUserPermissions(id, permissions);
      return;
    }
    await delay(200);
    const list = loadManagedUsers();
    const idx = list.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User not found');
    list[idx].permissions = permissions;
    saveManagedUsers(list);
  },

  // Super Admin only (API enforces it): sign off on staff an Admin created.
  review: async (id: string, approve: boolean, choice: { role?: string; permissions?: string[]; partnerCategory?: 'FREELANCER' | 'EXPERIENCED'; experienceYears?: number } = {}): Promise<void> => {
    if (!USE_REAL_API) throw new Error('Approvals need the API');
    if (approve) await apiClient.approveUser(id, choice);
    else await apiClient.rejectUser(id);
  },

  aadhaarUrls: async (id: string): Promise<{ frontUrl: string; backUrl: string | null }> => {
    if (!USE_REAL_API) throw new Error('Aadhaar documents are only stored when connected to the API');
    return apiClient.getAadhaarUrls(id);
  },

  // Full PAN number and links to its front/back images (Admin/Super Admin only on the API).
  panDetails: async (id: string): Promise<{ panNumber: string | null; url: string | null; backUrl: string | null }> => {
    if (USE_REAL_API) return apiClient.getPan(id);
    const u = loadManagedUsers().find(x => x.id === id);
    if (!u) throw new Error('User not found');
    return { panNumber: u.panNumber ?? null, url: null, backUrl: null };
  },

  // Edit the number, replace either image, or both.
  updatePan: async (id: string, data: { panNumber?: string; panImage?: File; panBackImage?: File }): Promise<void> => {
    if (USE_REAL_API) {
      const panKey = data.panImage ? await uploadToStorage(data.panImage, apiClient.getPanUploadUrl, 'PAN front') : undefined;
      const panBackKey = data.panBackImage ? await uploadToStorage(data.panBackImage, apiClient.getPanUploadUrl, 'PAN back') : undefined;
      await apiClient.updatePan(id, { panNumber: data.panNumber, panKey, panBackKey });
      return;
    }
    const list = loadManagedUsers();
    const idx = list.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User not found');
    if (data.panNumber) {
      list[idx].panNumber = data.panNumber.trim().toUpperCase();
      list[idx].panMasked = maskPan(list[idx].panNumber as string);
    }
    if (data.panImage || data.panBackImage) list[idx].hasPan = true;
    saveManagedUsers(list);
  },

  deletePan: async (id: string): Promise<void> => {
    if (USE_REAL_API) {
      await apiClient.deletePan(id);
      return;
    }
    const list = loadManagedUsers();
    const idx = list.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User not found');
    list[idx] = { ...list[idx], panNumber: undefined, panMasked: null, hasPan: false };
    saveManagedUsers(list);
  },

  setActive: async (id: string, isActive: boolean): Promise<void> => {
    if (USE_REAL_API) {
      if (!isActive) await apiClient.deleteUser(id);
      return;
    }
    await delay(250);
    const list = loadManagedUsers();
    const idx = list.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('User not found');
    if (list[idx].email.toLowerCase() === SUPER_ADMIN_EMAIL && !isActive) {
      throw new Error('The super admin account cannot be deactivated');
    }
    list[idx].isActive = isActive;
    saveManagedUsers(list);
  },

};

// Validate a managed user's account credentials (mock mode).
function findManagedCredential(email: string, password: string): ManagedUser | null {
  const user = loadManagedUsers().find(
    u => u.email.toLowerCase() === email.toLowerCase() && u.isActive,
  );
  if (user && user.password && user.password === password) return user;
  return null;
}

// ── Demo data generator ───────────────────────────────────────────────────────
// Populates the mock dashboard/board/analytics with realistic sample tickets so
// the app never looks empty in demo (mock) mode. Dates are relative to "now" so
// the charts and expiry alerts always stay current.
const dayMs = 86400000;
const iso = (offsetDays: number): string =>
  new Date(Date.now() + offsetDays * dayMs).toISOString();

const INSURERS = ['ICICI Lombard', 'Bajaj Allianz', 'HDFC Ergo', 'Tata AIG', 'Reliance General', 'New India Assurance'];

interface TicketSeed {
  type: Ticket['ticketType'];
  title: string;
  status: TicketStatus;
  priority: Priority;
  customer: string;
  mobile: string;
  reg: string;
  vehicle: string;
  insurer: string;
  policyType: PolicyType;
  premium: number;
  paid: PaymentStatus;
  insStatus: InsuranceStatus;
  expiryDays: number;   // days from now the policy expires
  createdDays: number;  // days ago the ticket was created (negative)
  assignedTo?: keyof typeof MOCK_USERS;
}

const TICKET_SEEDS: TicketSeed[] = [
  { type: 'Insurance', title: 'Comprehensive policy renewal', status: 'Open', priority: 'High', customer: 'Suresh Kumar', mobile: '+919845012301', reg: 'TN01AB1234', vehicle: 'Maruti Swift', insurer: INSURERS[0], policyType: 'Comprehensive', premium: 24500, paid: 'Pending', insStatus: 'ExpiringSoon', expiryDays: 12, createdDays: -3, assignedTo: 'employee' },
  { type: 'Insurance', title: 'Zero-dep renewal follow-up', status: 'InProgress', priority: 'High', customer: 'Meena Ramesh', mobile: '+919845012302', reg: 'TN07CD5678', vehicle: 'Hyundai Creta', insurer: INSURERS[1], policyType: 'ZeroDep', premium: 38900, paid: 'Partial', insStatus: 'ExpiringSoon', expiryDays: 25, createdDays: -6, assignedTo: 'employee' },
  { type: 'Insurance', title: 'Expired policy — urgent renewal', status: 'Open', priority: 'High', customer: 'Karthik Raja', mobile: '+919845012303', reg: 'TN09EF9012', vehicle: 'Honda City', insurer: INSURERS[2], policyType: 'Comprehensive', premium: 31200, paid: 'Pending', insStatus: 'Expired', expiryDays: -6, createdDays: -2, assignedTo: 'employee' },
  { type: 'Insurance', title: 'New comprehensive policy issued', status: 'Resolved', priority: 'Medium', customer: 'Divya Nair', mobile: '+919845012304', reg: 'TN10GH3456', vehicle: 'Toyota Innova', insurer: INSURERS[3], policyType: 'Comprehensive', premium: 45600, paid: 'Paid', insStatus: 'Active', expiryDays: 210, createdDays: -40 },
  { type: 'Insurance', title: 'Third-party renewal', status: 'InProgress', priority: 'Medium', customer: 'Anand Prakash', mobile: '+919845012305', reg: 'TN22JK7890', vehicle: 'Bajaj Pulsar', insurer: INSURERS[4], policyType: 'ThirdParty', premium: 8900, paid: 'Pending', insStatus: 'ExpiringSoon', expiryDays: 28, createdDays: -9 },
  { type: 'Insurance', title: 'Own-damage cover add-on', status: 'Resolved', priority: 'Low', customer: 'Priya Sundar', mobile: '+919845012306', reg: 'TN05LM2345', vehicle: 'Kia Seltos', insurer: INSURERS[5], policyType: 'OwnDamage', premium: 27300, paid: 'Paid', insStatus: 'Active', expiryDays: 155, createdDays: -70 },
  { type: 'O2Taxi', title: 'Rider booking payment mismatch', status: 'Open', priority: 'High', customer: 'Ravi Chandran', mobile: '+919845012307', reg: 'TN18NP6789', vehicle: 'Ertiga (O2 Fleet)', insurer: INSURERS[0], policyType: 'Comprehensive', premium: 41000, paid: 'Paid', insStatus: 'Active', expiryDays: 120, createdDays: -1 },
  { type: 'O2Taxi', title: 'Driver app trip not closing', status: 'InProgress', priority: 'Medium', customer: 'Ganesh M', mobile: '+919845012308', reg: 'TN18NP1122', vehicle: 'Dzire (O2 Fleet)', insurer: INSURERS[1], policyType: 'Comprehensive', premium: 39500, paid: 'Paid', insStatus: 'Active', expiryDays: 95, createdDays: -12 },
  { type: 'General', title: 'Company logo redesign request', status: 'Open', priority: 'Low', customer: 'Internal — Marketing', mobile: '+919845012309', reg: '—', vehicle: '—', insurer: INSURERS[2], policyType: 'Comprehensive', premium: 0, paid: 'Pending', insStatus: 'Active', expiryDays: 300, createdDays: -5 },
  { type: 'General', title: 'Vendor payment follow-up', status: 'InProgress', priority: 'Medium', customer: 'Internal — Accounts', mobile: '+919845012310', reg: '—', vehicle: '—', insurer: INSURERS[3], policyType: 'Comprehensive', premium: 0, paid: 'Pending', insStatus: 'Active', expiryDays: 300, createdDays: -18 },
  { type: 'DailyActivity', title: 'Field visit — Adyar branch', status: 'Resolved', priority: 'Low', customer: 'Team — Operations', mobile: '+919845012311', reg: '—', vehicle: '—', insurer: INSURERS[4], policyType: 'Comprehensive', premium: 0, paid: 'Paid', insStatus: 'Active', expiryDays: 300, createdDays: -4 },
  { type: 'DailyActivity', title: 'Policy document scanning batch', status: 'InProgress', priority: 'Medium', customer: 'Team — Backoffice', mobile: '+919845012312', reg: '—', vehicle: '—', insurer: INSURERS[5], policyType: 'Comprehensive', premium: 0, paid: 'Pending', insStatus: 'Active', expiryDays: 300, createdDays: -22 },
  { type: 'Support', title: 'Customer portal login issue', status: 'Open', priority: 'High', customer: 'Lakshmi Narayan', mobile: '+919845012313', reg: 'TN01QR3344', vehicle: 'Renault Kwid', insurer: INSURERS[0], policyType: 'ThirdParty', premium: 7600, paid: 'Paid', insStatus: 'Active', expiryDays: 60, createdDays: -2 },
  { type: 'Support', title: 'WhatsApp premium receipt request', status: 'Resolved', priority: 'Low', customer: 'Balaji S', mobile: '+919845012314', reg: 'TN02ST5566', vehicle: 'Ford EcoSport', insurer: INSURERS[1], policyType: 'Comprehensive', premium: 29800, paid: 'Paid', insStatus: 'Active', expiryDays: 175, createdDays: -33 },
  { type: 'Payment', title: 'Commission reconciliation', status: 'InProgress', priority: 'Medium', customer: 'Vinoth Kumar', mobile: '+919845012315', reg: 'TN04UV7788', vehicle: 'Mahindra XUV700', insurer: INSURERS[2], policyType: 'ZeroDep', premium: 52400, paid: 'Partial', insStatus: 'Active', expiryDays: 140, createdDays: -15 },
  { type: 'Office', title: 'Branch stationery procurement', status: 'Closed', priority: 'Low', customer: 'Internal — Admin', mobile: '+919845012316', reg: '—', vehicle: '—', insurer: INSURERS[3], policyType: 'Comprehensive', premium: 0, paid: 'Paid', insStatus: 'Active', expiryDays: 300, createdDays: -55 },
];

function buildMockTickets(): Ticket[] {
  return TICKET_SEEDS.map((s, i) => {
    const num = i + 1;
    const startDays = s.expiryDays - 365;
    return {
      id: `ticket-${String(num).padStart(3, '0')}`,
      ticketNumber: `TKT-${String(1000 + num)}`,
      title: s.title,
      status: s.status,
      priority: s.priority,
      ticketType: s.type,
      assignedToId: s.assignedTo ? MOCK_USERS[s.assignedTo].id : undefined,
      assignedToName: s.assignedTo ? MOCK_USERS[s.assignedTo].name : undefined,
      dueDate: iso(Math.max(1, s.expiryDays)),
      customerId: `cust-${String(num).padStart(3, '0')}`,
      customerName: s.customer,
      customerMobile: s.mobile,
      vehicleId: `veh-${String(num).padStart(3, '0')}`,
      vehicleRegNo: s.reg,
      vehicleName: s.vehicle,
      policy: {
        id: `pol-${String(num).padStart(3, '0')}`,
        insurer: s.insurer,
        policyNumber: `POL/${2025}/${String(10000 + num)}`,
        policyType: s.policyType,
        idv: s.premium > 0 ? s.premium * 20 : 0,
        netPremium: Math.round(s.premium / 1.18),
        gst: Math.round(s.premium - s.premium / 1.18),
        totalPremium: s.premium,
        ncbPercent: 20,
        startDate: iso(startDays),
        expiryDate: iso(s.expiryDays),
        insuranceStatus: s.insStatus,
      },
      payment: {
        amount: s.premium,
        paymentStatus: s.paid,
        paymentMode: s.paid === 'Paid' ? 'UPI' : undefined,
        paidAt: s.paid === 'Paid' ? iso(s.createdDays + 1) : undefined,
      },
      documents: [],
      activityLog: [
        {
          id: `log-${num}-1`,
          action: 'Ticket created',
          performedByName: 'Rajesh',
          createdAt: iso(s.createdDays),
        },
      ],
      createdAt: iso(s.createdDays),
      updatedAt: iso(Math.min(0, s.createdDays + 1)),
    };
  });
}

const MOCK_TICKETS: Ticket[] = buildMockTickets();

const MOCK_KPIS: DashboardKPIs = {
  totalTickets: 0, openTickets: 0, expiringIn30Days: 0,
  expiredPolicies: 0, premiumCollected: 0, pendingPayments: 0,
  insuranceTickets: 0,
  paymentTickets: 0,
  officeTickets: 0,
  otherTickets: 0,
  o2TaxiTickets: 0,
  generalTickets: 0,
  dailyActivityTickets: 0,
  supportTickets: 0,
};

let tickets = [...MOCK_TICKETS];
let nextNum = 1;

function buildKpis(): DashboardKPIs {
  const now = Date.now();
  const in30 = now + 30 * 86400000;

  const expiringIn30Days = tickets.filter((t) => {
    const d = new Date(policyExpiry(t)).getTime();
    return Number.isFinite(d) && d >= now && d <= in30;
  }).length;

  const premiumCollected = tickets
    .reduce((sum, t) => sum + (t.payment.collectedAmount || (t.status === 'Closed' && t.payment.paymentStatus === 'Paid' ? t.payment.amount || 0 : 0)), 0);

  const pendingPayments = tickets
    .filter(t => t.status !== 'Closed' && t.status !== 'Lost')
    .reduce((sum, t) => sum + paymentBalance(t.ticketType, t.payment, t.newPolicy).remaining, 0);

  const byType = (type: Ticket['ticketType']) => tickets.filter(t => t.ticketType === type).length;

  return {
    totalTickets: tickets.length,
    openTickets: tickets.filter(t => t.status === 'Open' || t.status === 'InProgress').length,
    expiringIn30Days,
    expiredPolicies: tickets.filter(t => t.policy.insuranceStatus === 'Expired').length,
    premiumCollected,
    pendingPayments,
    insuranceTickets: byType('Insurance'),
    paymentTickets: byType('Payment'),
    officeTickets: byType('Office'),
    otherTickets: byType('Other'),
    o2TaxiTickets: byType('O2Taxi'),
    generalTickets: byType('General'),
    dailyActivityTickets: byType('DailyActivity'),
    supportTickets: byType('Support'),
  };
}

// ── Credential map for account login ─────────────────────────────────────────
const CREDENTIALS: Record<string, { password: string; userKey: keyof typeof MOCK_USERS }> = {
  'rajesh@askussolutions.in':   { password: 'Askus@2026', userKey: 'admin' },
  'employee@askussolutions.in': { password: 'Askus@2026', userKey: 'employee' },
  'agent@askussolutions.in':    { password: 'Askus@2026', userKey: 'agent' },
};

// ── Mock implementations ──────────────────────────────────────────────────────
const mockImpl = {
  sendOTP: async (_mobile: string, _other?: string, _channel?: 'whatsapp'): Promise<OTPResponse> => {
    await delay(600);
    return { success: true, sessionId: 'mock-session-' + Date.now(), message: 'OTP sent' };
  },

  verifyOTP: async (emailOrMobile: string, otpOrPassword: string, sessionId: string, _other?: OtherContact): Promise<AuthResponse> => {
    await delay(800);
    // Company-email restriction: any email-based login must use @askussolutions.in
    if (emailOrMobile.includes('@') && !isAllowedEmail(emailOrMobile)) {
      throw new Error('Access restricted to @askussolutions.in accounts');
    }
    const cred = CREDENTIALS[emailOrMobile.toLowerCase()];
    if (cred) {
      // Account login: validate password
      if (otpOrPassword !== cred.password) throw new Error('Invalid credentials');
      return {
        token: 'mock-jwt-' + Date.now(),
        expiresAt: new Date(Date.now() + 12 * 3600 * 1000).toISOString(),
        user: MOCK_USERS[cred.userKey],
      };
    }
    // Account login for Admin-created users (persisted directory)
    if (emailOrMobile.includes('@')) {
      const managed = findManagedCredential(emailOrMobile, otpOrPassword);
      if (managed) {
        return {
          token: 'mock-jwt-' + Date.now(),
          expiresAt: new Date(Date.now() + 12 * 3600 * 1000).toISOString(),
          user: {
            id: managed.id, name: managed.name, email: managed.email,
            mobile: managed.mobile, role: managed.role, branchId: managed.branchId,
          },
        };
      }
    }
    // Mobile OTP login — Firebase-verified or demo mock session
    if (sessionId && (sessionId.startsWith('mock-session-') || sessionId === 'firebase-verified')) {
      return {
        token: 'mock-jwt-' + Date.now(),
        expiresAt: new Date(Date.now() + 12 * 3600 * 1000).toISOString(),
        user: MOCK_USERS.admin,
      };
    }
    throw new Error('Invalid email or password');
  },

  getKPIs: async (_userId?: string): Promise<DashboardKPIs> => { await delay(300); return buildKpis(); },

  getExpiryAlerts: async (days = 30, _userId?: string): Promise<Ticket[]> => {
    await delay(300);
    const cutoff = new Date(Date.now() + days * 86400000);
    return tickets.filter(t => new Date(policyExpiry(t)) <= cutoff).slice(0, 8);
  },

  getMonthlyData: async (_userId?: string) => {
    await delay(300);
    const now = new Date();
    const months: { month: string; tickets: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const count = tickets.filter(t => {
        const c = new Date(t.createdAt);
        return c.getFullYear() === d.getFullYear() && c.getMonth() === d.getMonth();
      }).length;
      months.push({ month: d.toLocaleString('en-US', { month: 'short' }), tickets: count });
    }
    return months;
  },

  getTickets: async (params: { search?: string; status?: string; priority?: string; insurer?: string; ticketType?: string; excludeType?: string; page?: number; pageSize?: number; assignedToId?: string; createdById?: string; drafts?: boolean; hideClosed?: boolean }): Promise<PaginatedResponse<Ticket>> => {
    await delay(350);
    let result = [...tickets];
    result = params.drafts
      ? result.filter(t => t.isDraft && (!t.draftExpiresAt || new Date(t.draftExpiresAt) > new Date()))
      : result.filter(t => !t.isDraft);
    if (params.search) {
      const q = params.search.toLowerCase();
      result = result.filter(t =>
        t.vehicleRegNo.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.ticketNumber.toLowerCase().includes(q) ||
        t.vehicleName.toLowerCase().includes(q)
      );
    }
    if (params.hideClosed && !params.search && !params.status) result = result.filter(t => t.status !== 'Closed' || t.ticketType === 'DailyActivity');
    if (params.status)   result = result.filter(t => t.status === params.status);
    if (params.priority) result = result.filter(t => t.priority === params.priority);
    if (params.insurer)  result = result.filter(t => t.policy.insurer === params.insurer);
    if (params.ticketType) result = result.filter(t => t.ticketType === params.ticketType);
    if (params.excludeType) result = result.filter(t => t.ticketType !== params.excludeType);
    if (params.assignedToId) result = result.filter(t => t.assignedToId === params.assignedToId);
    if (params.createdById) result = result.filter(t => t.createdById === params.createdById);
    const page = params.page ?? 1;
    const pageSize = params.pageSize ?? 20;
    return { data: result.slice((page - 1) * pageSize, page * pageSize), total: result.length, page, pageSize };
  },

  getTicketById: async (id: string): Promise<Ticket | null> => {
    await delay(250);
    return tickets.find(t => t.id === id) ?? null;
  },

  /** The newest insurance work item on this vehicle number, if any. Spaces, dashes and case are ignored. */
  vehicleCheck: async (regNo: string): Promise<VehicleTicket | null> => {
    await delay(250);
    const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const reg = plain(regNo);
    if (!reg) return null;
    const hit = tickets.filter(t => !t.isDraft && t.ticketType === 'Insurance' && plain(t.vehicleRegNo || '') === reg).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return hit ? { exists: true, recent: dayjs(hit.createdAt).isAfter(dayjs().subtract(9, 'month')), ticketId: hit.id, ticketNumber: hit.ticketNumber, status: hit.status, customerName: hit.customerName, vehicleName: hit.vehicleName, assignedToName: hit.assignedToName, createdAt: hit.createdAt, canOpen: true } : null;
  },

  policyLookup: async (regNo: string): Promise<PolicySummary[]> => {
    await delay(250);
    const plain = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return tickets.filter(t => t.ticketType === 'Insurance' && plain(regNo) !== '' && plain(t.vehicleRegNo || '') === plain(regNo)).map(t => ({
      ticketId: t.id, ticketNumber: t.ticketNumber, status: t.status, vehicleRegNo: t.vehicleRegNo, vehicleName: t.vehicleName, customerName: t.customerName,
      insurer: t.newPolicy?.insurer ?? null, policyNumber: t.newPolicy?.policyNumber ?? null, startDate: t.newPolicy?.startDate ?? null, expiryDate: t.newPolicy?.expiryDate ?? null,
      state: t.newPolicy?.policyNumber ? 'active' : 'pending', canOpen: true,
    }));
  },

  createTicket: async (data: Partial<Ticket>): Promise<Ticket> => {
    await delay(500);
    const ticket: Ticket = {
      id: 'tkt-' + Date.now(), ticketNumber: `TKT-00${nextNum++}`,
      title: data.title ?? 'New ticket', status: data.status ?? 'Open',
      priority: data.priority ?? 'Medium', ticketType: data.ticketType ?? 'Insurance', assignedToName: data.assignedToName,
      customerId: data.customerId ?? '', customerName: data.customerName ?? '',
      customerMobile: data.customerMobile ?? '', vehicleId: data.vehicleId ?? '',
      vehicleRegNo: data.vehicleRegNo ?? '', vehicleName: data.vehicleName ?? '',
      internalNotes: data.internalNotes, dueDate: data.dueDate,
      policy: data.policy ?? { id: 'pol-' + Date.now(), insurer: '', policyType: 'Comprehensive', netPremium: 0, gst: 0, totalPremium: 0, ncbPercent: 0, startDate: '', expiryDate: '', insuranceStatus: 'Active' },
      payment: data.payment ?? { amount: 0, paymentStatus: 'Pending' },
      paymentTicketData: data.paymentTicketData,
      officeTicketData: data.officeTicketData,
      otherTicketData: data.otherTicketData,
      o2TaxiTicketData: data.o2TaxiTicketData,
      dailyActivityTicketData: data.dailyActivityTicketData,
      supportTicketData: data.supportTicketData,
      generalTicketData: data.generalTicketData,
      documents: [],
      activityLog: [{ id: 'log-' + Date.now(), action: 'created this ticket', performedByName: 'You', createdAt: new Date().toISOString() }],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      isDraft: data.isDraft ?? false,
      draftExpiresAt: data.isDraft ? new Date(Date.now() + 48 * 60 * 60_000).toISOString() : null,
      draftFormData: data.isDraft ? (data.draftFormData ?? {}) : null,
    };
    tickets.unshift(ticket);
    return ticket;
  },

  discardDraft: async (id: string): Promise<void> => {
    await delay(300);
    const idx = tickets.findIndex(t => t.id === id && t.isDraft);
    if (idx !== -1) tickets.splice(idx, 1);
  },

  updateTicketStatus: async (id: string, status: string, note?: string, cashback?: NonNullable<Ticket['cashback']>, _renewalDate?: string): Promise<void> => {
    await delay(400);
    const t = tickets.find(t => t.id === id);
    if (t) {
      t.status = status as Ticket['status']; t.updatedAt = new Date().toISOString();
      if (cashback) t.cashback = cashback;
      t.activityLog.push({ id: 'log-' + Date.now(), action: `changed status to ${status}`, note, performedByName: 'You', createdAt: new Date().toISOString() });
    }
  },

  updateTicket: async (id: string, { was: _was, seen: _seen, overwrite: _overwrite, ...data }: Partial<Ticket> & EditBase): Promise<Ticket> => {
    await delay(500);
    const idx = tickets.findIndex(t => t.id === id);
    if (idx === -1) throw new Error('Ticket not found');
    tickets[idx] = { ...tickets[idx], ...data, updatedAt: new Date().toISOString() };
    tickets[idx].activityLog.push({ id: 'log-' + Date.now(), action: 'ticket updated', performedByName: 'You', createdAt: new Date().toISOString() });
    return tickets[idx];
  },

  addReceipt: async (id: string, receipt: { amount: number; receivedOn: string; mode?: string }): Promise<void> => {
    await delay(300);
    const t = tickets.find(t => t.id === id);
    if (!t) return;
    const receipts = [...receiptsOf(t.payment), { id: 'r-' + Date.now(), byName: 'You', at: new Date().toISOString(), ...receipt }];
    t.payment = { ...t.payment, receipts, collectedAmount: receipts.filter(r => !r.cancelled).reduce((n, r) => n + r.amount, 0) };
  },
  cancelReceipt: async (id: string, receiptId: string, reason: string): Promise<void> => {
    await delay(300);
    const t = tickets.find(t => t.id === id);
    if (!t) return;
    const receipts = receiptsOf(t.payment).map(r => r.id === receiptId ? { ...r, cancelled: { byName: 'You', at: new Date().toISOString(), reason } } : r);
    t.payment = { ...t.payment, receipts, collectedAmount: receipts.filter(r => !r.cancelled).reduce((n, r) => n + r.amount, 0) };
  },
  updatePayment: async (id: string, { reason: _reason, ...paymentData }: Partial<Ticket['payment']> & { reason?: string }): Promise<void> => {
    await delay(400);
    const t = tickets.find(t => t.id === id);
    if (t) {
      t.payment = { ...t.payment, ...paymentData };
      t.activityLog.push({ id: 'log-' + Date.now(), action: `payment updated — ${paymentData.paymentStatus}`, performedByName: 'You', createdAt: new Date().toISOString() });
    }
  },

  addComment: async (id: string, note: string): Promise<void> => {
    await delay(300);
    const t = tickets.find(t => t.id === id);
    if (t) t.activityLog.push({ id: 'log-' + Date.now(), action: 'added a comment', note, performedByName: 'You', createdAt: new Date().toISOString() });
  },

  uploadDocument: async (id: string, file: File, type: string): Promise<void> => {
    await delay(600);
    const t = tickets.find(t => t.id === id);
    if (t) {
      t.documents.push({ id: 'doc-' + Date.now(), type: type as 'RC' | 'Insurance' | 'Other', fileName: file.name, fileUrl: URL.createObjectURL(file), fileSizeBytes: file.size, uploadedAt: new Date().toISOString() });
      t.activityLog.push({ id: 'log-' + Date.now(), action: `uploaded ${type} copy`, performedByName: 'You', createdAt: new Date().toISOString() });
    }
  },

  deleteDocument: async (ticketId: string, docId: string): Promise<void> => {
    await delay(300);
    const t = tickets.find(t => t.id === ticketId);
    if (t) t.documents = t.documents.filter(d => d.id !== docId);
  },

  getPremiumIntimation: async (ticketId: string): Promise<PremiumIntimationData | null> => {
    await delay(200);
    return tickets.find(t => t.id === ticketId)?.premiumIntimation ?? null;
  },

  savePremiumIntimation: async (ticketId: string, input: PremiumIntimationInput): Promise<{ message: string; data: PremiumIntimationData; documentId: string; customerDocumentId?: string }> => {
    await delay(500);
    const t = tickets.find(t => t.id === ticketId);
    if (!t) throw new Error('Work item not found');
    const totals = computePremiumIntimationTotals(input);
    const data: PremiumIntimationData = { ...input, ...totals };
    t.premiumIntimation = data;
    const customer = t.documents.find(d => d.type === 'PremiumIntimationCustomer');
    if (customer) { customer.uploadedAt = new Date().toISOString(); }
    else t.documents.push({ id: 'doc-c-' + Date.now(), type: 'PremiumIntimationCustomer', fileName: `Premium Intimation (Customer) - ${t.vehicleRegNo || t.ticketNumber}.pdf`, fileUrl: '', fileSizeBytes: 0, uploadedAt: new Date().toISOString() });
    t.activityLog.push({ id: 'log-' + Date.now(), action: 'generated Premium Intimation', performedByName: 'You', createdAt: new Date().toISOString() });
    const customerDocumentId = t.documents.find(d => d.type === 'PremiumIntimationCustomer')!.id;
    return { message: 'Premium Intimation saved', data, documentId: customerDocumentId, customerDocumentId };
  },

  saveQuotationComparison: async (ticketId: string, { was: _was, overwrite: _overwrite, ...input }: QuotationComparisonData & Omit<EditBase, 'seen'>): Promise<{ message: string; data: QuotationComparisonData; customerDocumentId?: string }> => {
    const data: QuotationComparisonData = { ...input, rows: input.rows.map((r) => calcQuote(r)) };
    await delay(500);
    const t = tickets.find(t => t.id === ticketId);
    if (!t) throw new Error('Work item not found');
    t.quotationComparison = data;
    if (!t.documents.some(d => d.type === 'QuotationCustomer')) t.documents.push({ id: 'doc-qc-' + Date.now(), type: 'QuotationCustomer', fileName: `Insurance Quotation (Customer) - ${t.vehicleRegNo || t.ticketNumber}.pdf`, fileUrl: '', fileSizeBytes: 0, uploadedAt: new Date().toISOString() });
    t.activityLog.push({ id: 'log-' + Date.now(), action: `generated ${data.rows.length} insurance quotations`, performedByName: 'You', createdAt: new Date().toISOString() });
    return { message: 'Quotations saved', data, customerDocumentId: t.documents.find(d => d.type === 'QuotationCustomer')!.id };
  },

  escalateTicket: async (ticketId: string, _reason: string): Promise<{ told: string[]; missed: string[] }> => {
    await delay(300);
    const t = tickets.find(t => t.id === ticketId);
    if (t) t.priority = 'Critical';
    return { told: ['Admin'], missed: [] };
  },

  createPaymentOrder: async (_ticketId: string): Promise<{ orderId: string; paymentSessionId: string; env: string; amount: number }> => {
    await delay(400);
    return { orderId: 'MOCK_ORDER', paymentSessionId: 'mock_session', env: 'sandbox', amount: 0 };
  },

  verifyPaymentOrder: async (_ticketId: string, _orderId: string): Promise<{ orderStatus: string; paymentStatus: string }> => {
    await delay(400);
    return { orderStatus: 'PAID', paymentStatus: 'Paid' };
  },
};

// ── Exported api — real backend when available, mock otherwise ────────────────
export const api: typeof mockImpl & {
  verifyOTP(email: string, password: string, sessionId: string, other?: OtherContact): Promise<AuthResponse>;
} = USE_REAL_API
  ? {
      // Auth
      sendOTP: async (identifier: string, other?: string, channel?: 'whatsapp') => {
        const r = await apiClient.requestOtp(identifier, other, channel);
        return {
          success: r.sent,
          sessionId: 'otp-requested',
          message: r.sent ? 'OTP sent' : 'No code sent',
          status: r.status,
          needs: r.needs,
          channels: r.channels,
          emailHint: r.emailHint,
          mobileHint: r.mobileHint,
          whatsappFailed: r.whatsappFailed,
          emailFailed: r.emailFailed,
        };
      },
      verifyOTP: (identifier: string, code: string, _sessionId: string, other?: OtherContact) =>
        apiClient.verifyOtp(identifier, code, other),

      // Dashboard
      getKPIs:         (userId?: string) => apiClient.getKPIs(userId),
      getExpiryAlerts: (days = 30, userId?: string) => apiClient.getExpiryAlerts(days, userId),
      getMonthlyData:  (userId?: string) => apiClient.getMonthlyData(userId),

      // Tickets
      getTickets:          (params) => apiClient.getTickets(params),
      getTicketById:       (id) => apiClient.getTicketById(id),
      vehicleCheck:        (regNo) => apiClient.vehicleCheck(regNo),
      policyLookup:        (regNo) => apiClient.policyLookup(regNo),
      createTicket:        (data) => apiClient.createTicket(data),
      updateTicket:        (id, data) => apiClient.updateTicket(id, data),
      discardDraft:        (id) => apiClient.discardDraft(id),
      updateTicketStatus:  (id, status, note, cashback, renewalDate) => apiClient.updateTicketStatus(id, status, note, cashback, renewalDate),
      updatePayment:       (id, data) => apiClient.updatePayment(id, data),
      addReceipt:          (id, receipt) => apiClient.addReceipt(id, receipt),
      cancelReceipt:       (id, receiptId, reason) => apiClient.cancelReceipt(id, receiptId, reason),
      addComment:          (id, note) => apiClient.addComment(id, note),
      uploadDocument:      (id, file, type) => apiClient.uploadDocument(id, file, type),
      deleteDocument:      (ticketId, docId) => apiClient.deleteDocument(ticketId, docId),
      getPremiumIntimation: (ticketId) => apiClient.getPremiumIntimation(ticketId),
      savePremiumIntimation: (ticketId, data) => apiClient.savePremiumIntimation(ticketId, data),
      saveQuotationComparison: (ticketId, data) => apiClient.saveQuotationComparison(ticketId, data),
      escalateTicket:      (id, reason) => apiClient.escalateTicket(id, reason),
      createPaymentOrder:  (ticketId) => apiClient.createPaymentOrder(ticketId),
      verifyPaymentOrder:  (ticketId, orderId) => apiClient.verifyPaymentOrder(ticketId, orderId),
    }
  : mockImpl;
