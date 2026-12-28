export type TicketStatus = 'Open' | 'InProgress' | 'AwaitingResponse' | 'Resolved' | 'Closed' | 'Reopened' | 'Lost';
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low';
export type TicketType =
  | 'Insurance'
  | 'O2Taxi'
  | 'General'
  | 'DailyActivity'
  | 'Support'
  | 'Payment'
  | 'Office'
  | 'Other'
  | 'Loans'
  | 'NewInsurance'
  | 'CCBillPayment'
  | 'CCSwipe';
export type FuelType = 'Petrol' | 'Diesel' | 'Electric' | 'CNG' | 'Hybrid';
export type PolicyType = 'Comprehensive' | 'ThirdParty' | 'OwnDamage' | 'ZeroDep' | 'Bundled';
export type PaymentStatus = 'Pending' | 'Paid' | 'Partial' | 'Refunded';
export type CommissionStatus = 'Pending' | 'Approved' | 'Paid';
export type OwnerType = 'OWN' | 'CORPORATE';
export type InsuranceStatus = 'Active' | 'ExpiringSoon' | 'Expired' | 'Cancelled' | 'NewPolicy';

// ── Roles ─────────────────────────────────────────────────────────────────────
// SuperAdmin → everything; the only role that can create Admins
// Admin      → everything except Super Admin powers; creates Employees/Agents and grants them permissions
// Employee / Agent → only the permissions an Admin has granted them
export type UserRole = 'SuperAdmin' | 'Admin' | 'Employee' | 'Agent';

export const PERMISSION_OPTIONS = [
  { value: 'tickets', label: 'Work Items, board & calendar' },
  { value: 'payments', label: 'Payments' },
  { value: 'timesheet', label: 'Timesheet' },
  { value: 'kb', label: 'Knowledge base (edit)' },
  { value: 'users', label: 'View staff list' },
  { value: 'reports', label: 'Dashboard & reports' },
  { value: 'loans', label: 'Askus Financial Services (view and work on applications)' },
  { value: 'insurance', label: 'Insurance requests (view and work on them)' },
] as const;
export type Permission = (typeof PERMISSION_OPTIONS)[number]['value'];

export interface User {
  id: string;
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  age?: number | null;
  mobile: string;
  /** Staff or partner code such as ASPA000001. */
  userCode?: string | null;
  /** For an Askus Partner: FREELANCER or EXPERIENCED, and the years of experience. */
  partnerCategory?: 'FREELANCER' | 'EXPERIENCED' | null;
  experienceYears?: number | null;
  email?: string;
  role: UserRole;
  permissions?: string[];
  hasAadhaar?: boolean;
  hasPan?: boolean;
  /** Masked PAN (for example AB******4F); the full number is only fetched on demand. */
  panMasked?: string | null;
  approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  branchId: string;
  /** Employee/Agent only: the Admin they report to (null = unassigned). Super Admin sees and edits it. */
  reportingAdminId?: string | null;
}

export interface Customer {
  id: string;
  name: string;
  mobile: string;
  email?: string;
  address?: string;
  city?: string;
  pincode?: string;
}

export interface Vehicle {
  id: string;
  registrationNo: string;
  make: string;
  model: string;
  year: number;
  fuelType: FuelType;
  engineCC?: number;
  chassisNo?: string;
  engineNo?: string;
  colour?: string;
  customerId: string;
}

export interface InsurancePolicy {
  lastInsuranceAmount?: number;
  /** The previous insurance details entered are placeholders, not the customer's real policy. */
  dummyValues?: boolean;
  id: string;
  insurer: string;
  policyNumber?: string;
  policyType: PolicyType;
  idv?: number;
  netPremium: number;
  gst: number;
  totalPremium: number;
  ncbPercent: number;
  startDate: string;
  expiryDate: string;
  /** On finished work: the expiry of the policy that was renewed (`expiryDate` is then the new one's). */
  previousExpiryDate?: string;
  renewalDate?: string;
  insuranceStatus: InsuranceStatus;
}

/** Sent with a save: what the person had on screen when they started, so another person's changes since are kept. */
export interface EditBase { was?: object; seen?: object; overwrite?: boolean }

/** One amount received from the customer. A wrong one is cancelled, never removed. */
export interface PaymentReceipt {
  id: string;
  amount: number;
  receivedOn?: string;
  mode?: string;
  byName: string;
  at?: string;
  /** Set for money that came through the payment gateway. */
  transactionId?: string;
  cancelled?: { byName: string; at: string; reason: string };
}

export interface TicketPayment {
  linkUrl?: string;
  linkAmount?: number;
  linkCreatedAt?: string;
  amount: number;
  paymentStatus: PaymentStatus;
  collected?: boolean;
  /** Received from the customer so far (all instalments added up). */
  collectedAmount?: number;
  /** What `collectedAmount` is made of. */
  receipts?: PaymentReceipt[];
  /** Cashback on non-insurance work; insurance keeps it in the New Policy Details. */
  cashbackAmount?: number;
  paymentMode?: string;
  transactionId?: string;
  paidAt?: string;
  /** The insurer the customer chose and paid for (set by the online payment). */
  insurer?: string;
  quoteRow?: number;
}

/* ── Payment Ticket Specific ──────────────────────────────────────────── */
export interface PaymentTicketData {
  policyIssuedDate?: string;
  policyNumber?: string;
  agentName?: string;
  insuranceCompany?: string;
  ownerType?: 'OWN' | 'CORPORATE';
  partnerName?: string;
  policyType?: PolicyType;
  policyStatus?: 'Active' | 'Inactive' | 'Renewal';
  totalPremium?: number;
  amountPaidByCustomer?: number;
  balancePremiumAmount?: number;
  netCommission?: number;
  marginAmount?: number;
  offerDiscount?: number;
  tds?: number;
  amountReceivableFromCustomer?: number;
  commissionPercent?: number;
  commissionStatus?: 'Pending' | 'Approved' | 'Paid';
  paymentMode?: string;
  paymentReceivingDate?: string;
  renewalDueDate?: string;
  remarks?: string;
  sourceReferral?: string;
  commissionToPayReferral?: number;
  commissionPaymentStatus?: 'Pending' | 'Approved' | 'Paid';
}

/* ── Office Ticket Specific ──────────────────────────────────────────── */
export interface OfficeTicketData {
  workDescription?: string;
  responsiblePerson?: string;
  remarks?: string;
  startDate?: string;
  endDate?: string;
  closedDate?: string;
  comments?: string;
}

/* ── Other Ticket Specific ───────────────────────────────────────────── */
export interface OtherTicketData {
  createdBy?: string;
  assignedName?: string;
  remarks?: string;
  comments?: string;
  startDate?: string;
  endDate?: string;
}

export interface NewInsuranceTicketData {
  vehicleCategory?: string; vehicleStatus?: string; registrationNumber?: string; makeAndModel?: string; variant?: string;
  fuelType?: string; registrationDate?: string; manufactureMonth?: string; coverType?: string; idv?: number;
  preferredInsurers?: string[]; addOns?: string[]; previousPolicyType?: string; previousInsurer?: string; previousExpiry?: string;
  expiredOver90Days?: string; claimMade?: string; previousNcb?: string; ownershipChanged?: string; ownerType?: string;
  gender?: string; email?: string; address?: string; city?: string; pincode?: string; vehicleOnLoan?: string;
  nomineeName?: string; nomineeRelationship?: string; nomineeAge?: number;
}

export interface InsuranceDetails {
  vehicleType?: string | null; accidentCovers?: string[]; planDurationYears?: number | null;
  voluntaryDeductible?: number | null; discountPercent?: number | null;
  accessoryCovers?: string[]; vehicleUsage?: string | null; variant?: string | null; registrationDate?: string | null;
  manufactureMonth?: string | null; tpExpiryDate?: string | null; claimMade?: boolean | null; ownerType?: string | null; ownershipTransfer?: boolean | null;
  previousOwnerName?: string | null; previousOwnerAddress?: string | null; previousOwnerCity?: string | null; previousOwnerPincode?: string | null; previousOwnerPhone?: string | null;
  vehicleYear?: number | null; fuelType?: string | null; vehicleColour?: string | null; chassisNumber?: string | null;
  engineNumber?: string | null; ownerAddress?: string | null; ownerCity?: string | null; ownerPincode?: string | null; kycStatus?: string | null; newCoverType: string; newIdv?: number | null;
  preferredInsurers: string[]; addOns: string[];
  nominee: { fullName: string; relationship: string; age: number } | null;
}

export interface LoanDetails {
  loanType: string; amount: number; tenureMonths: number; purpose?: string | null; existingEmi?: number | null; lender?: string | null;
  dateOfBirth: string; gender?: string | null; panNumber: string; email?: string | null; address: string; city: string; state: string; pincode: string;
  employmentType: string; employerName?: string | null; designation?: string | null; workExperienceYears?: number | null; monthlyIncome: number;
  salaryPaymentMode?: string | null; salaryBank?: string | null;
}

export interface LoanTicketData {
  loanType: string;
  loanAmount?: number;
  lender?: string;
  description?: string;
}

export interface O2TaxiTicketData {
  appName?: string;
  queryType?: 'BookingIssue' | 'PaymentIssue' | 'TripIssue' | 'DriverIssue' | 'AppIssue' | 'Other';
  issueSummary?: string;
  riderOrDriverName?: string;
  contactNumber?: string;
  tripId?: string;
  severity?: 'Low' | 'Medium' | 'High' | 'Critical';
  expectedResolutionDate?: string;
  remarks?: string;
}

export interface DailyActivityTicketData {
  employeeName?: string;
  activityDate?: string;
  taskTitle?: string;
  taskDescription?: string;
  expectedCompletion?: string;
  actualCompletion?: string;
  workStatus?: 'NotStarted' | 'InProgress' | 'Completed' | 'Blocked';
  blockers?: string;
  managerNotes?: string;
}

export interface SupportTicketData {
  channel?: 'Call' | 'WhatsApp' | 'Email' | 'InPerson' | 'Portal';
  issueCategory?: 'Endorsement' | 'Claim' | 'Technical' | 'CustomerQuery' | 'PaymentSupport' | 'PolicySupport' | 'Other';
  issueSummary?: string;
  reporterName?: string;
  reporterContact?: string;
  severity?: 'Low' | 'Medium' | 'High' | 'Critical';
  rootCause?: string;
  resolutionNotes?: string;
  resolvedAt?: string;
}

/** The policy behind an insurance work item, as shown where another work item links to it. */
export interface PolicySummary {
  ticketId: string; ticketNumber: string; status: string;
  vehicleRegNo: string; vehicleName: string; customerName: string;
  insurer: string | null; policyNumber: string | null; startDate: string | null; expiryDate: string | null;
  /** pending: no policy has been issued on that work item yet. */
  state: 'active' | 'upcoming' | 'expired' | 'pending';
  canOpen: boolean;
}

/** An endorsement, claim or support item raised on an insurance work item's vehicle. */
export interface LinkedRequest {
  id: string; ticketNumber: string; status: string; createdAt: string; assignedToName: string | null;
  category: string | null; summary: string | null; canOpen: boolean;
  /** The work item it was raised on, when that is another year's policy of the same vehicle. */
  otherPolicy: string | null;
}

export interface GeneralTicketData {
  requestCategory?: 'PaymentFollowup' | 'CompanyLogo' | 'AdminTask' | 'DocumentTask' | 'Other';
  requestTitle?: string;
  requestDescription?: string;
  requestedBy?: string;
  assignedTeam?: string;
  targetDate?: string;
  budgetAmount?: number;
  remarks?: string;
}

export interface TicketDocument {
  id: string;
  type: 'RC' | 'Insurance' | 'Aadhaar' | 'PAN' | 'VehiclePhoto' | 'SalarySlip' | 'BankStatement' | 'ITR' | 'IncomeProof' | 'CardImage' | 'PremiumIntimation' | 'PremiumIntimationCustomer' | 'QuotationComparison' | 'QuotationCustomer' | 'PolicyCopy' | 'PaymentProof' | 'CashbackProof' | 'CommissionProof' | 'Other';
  fileName: string;
  fileUrl: string;
  fileSizeBytes: number;
  uploadedAt: string;
}

/** One editable line of the Own Damage / Third Party breakdown; a negative amount is a deduction (e.g. NCB). */
export interface PremiumIntimationLine {
  label: string;
  amount: number;
}

/** What staff fill in to generate a work item's Premium Intimation document. */
export interface PremiumIntimationInput {
  zone?: string;
  capacitySpecs?: string;
  quoteRefNo?: string;
  asOnDate?: string;
  planYears?: number;
  vehicleAgeYears?: number;
  intermediary?: string;
  odRows: PremiumIntimationLine[];
  tpRows: PremiumIntimationLine[];
  gstPercent: number;
}

/** An add-on cover; its amount is part of that side's premium (before GST). */
export interface QuoteAddon {
  label: string;
  amount: number;
  side: 'OD' | 'TP';
}

/** One insurer's quote for the vehicle. `percentage` is free text ("20%", "OD-25% TP-35%"). */
export interface QuoteRow {
  addons?: QuoteAddon[];
  /** https:// payment page or upi://pay link for this insurer. */
  paymentLink?: string;
  insurer: string;
  partner?: string;
  policyType?: string;
  idv?: number;
  /** Own Damage premium, before GST. */
  odPremium?: number;
  /** Third Party premium, before GST. */
  tpPremium?: number;
  /** OD + TP + GST; worked out from them whenever either is given. */
  policyAmount?: number;
  /** Commission we get on the OD / TP premium, in percent. */
  odCommissionPct?: number;
  tpCommissionPct?: number;
  /** Free-text commission note from older quotes; replaced by the two percentages above. */
  percentage?: string;
  /** TDS cut from the commission: its percent and amount (worked out). */
  tdsPct?: number;
  tds?: number;
  /** Commission after TDS. */
  commission?: number;
  margin?: number;
  offer?: number;
  /** Staff chose to give the customer no discount on this quote. */
  noOffer?: boolean;
  /** Discount typed in by staff, used instead of the worked-out one. */
  customOffer?: number;
  payable?: number;
  /** Own Damage premium before the discount; when given, the OD premium is worked out from it and the discount. */
  basicOd?: number;
  /** OD discount, in percent. */
  odDiscount?: number;
  gridPoints?: string;
  /** PB Partners activity points, when the commission is paid in points instead of a percentage. */
  activityPoints?: number;
}

export interface QuotationComparisonData {
  quoteDate?: string;
  ccGvw?: string;
  rows: QuoteRow[];
}

/** The saved input plus the totals computed from it when it was last generated. */
export interface PremiumIntimationData extends PremiumIntimationInput {
  odTotal: number;
  tpTotal: number;
  netPremium: number;
  gstAmount: number;
  totalPayable: number;
}

export interface ActivityLog {
  id: string;
  action: string;
  note?: string;
  performedByName: string;
  createdAt: string;
  /** About money: entered, changed, removed or sent. */
  amount?: boolean;
}

export interface Ticket {
  /** The policy the insurer issued (insurance items). */
  newPolicy?: import('../lib/newPolicy').NewPolicy | null;
  cashback?: { customerAmount: number; partnerAmount: number; partnerName?: string | null } | null;
  id: string;
  ticketNumber: string;
  title: string;
  status: TicketStatus;
  priority: Priority;
  ticketType: TicketType;
  assignedToId?: string;
  assignedToName?: string;
  /** The Askus Partner who referred the customer. */
  referredById?: string | null;
  referredByName?: string | null;
  createdById?: string | null;
  /** Support items: the insurance work item this is about. */
  linkedTicketId?: string | null;
  linkedPolicy?: PolicySummary | null;
  /** Insurance items: the endorsements, claims and support work on this vehicle. */
  linkedRequests?: LinkedRequest[];
  /** Who created it; null for customer-raised and pre-existing tickets. */
  createdByName?: string | null;
  /** False when an Admin is looking at another team's item: view only. */
  canEdit?: boolean;
  dueDate?: string;
  internalNotes?: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  vehicleId: string;
  vehicleRegNo: string;
  vehicleName: string;
  policy: InsurancePolicy;
  payment: TicketPayment;
  documents: TicketDocument[];
  activityLog: ActivityLog[];
  paymentTicketData?: PaymentTicketData;
  officeTicketData?: OfficeTicketData;
  otherTicketData?: OtherTicketData;
  o2TaxiTicketData?: O2TaxiTicketData;
  loanTicketData?: LoanTicketData;
  creditCardTicketData?: CreditCardTicketData;
  loanDetails?: (LoanDetails & { ticketId?: string }) | null;
  insuranceDetails?: InsuranceDetails | null;
  /** The editable rows behind the generated Premium Intimation PDF (Insurance work items only). */
  premiumIntimation?: PremiumIntimationData | null;
  /** The insurer-by-insurer quotes offered for this vehicle (Insurance work items only). */
  quotationComparison?: QuotationComparisonData | null;
  /** List rows of insurance items only. */
  vehicleType?: string | null;
  newInsuranceTicketData?: NewInsuranceTicketData;
  dailyActivityTicketData?: DailyActivityTicketData;
  supportTicketData?: SupportTicketData;
  generalTicketData?: GeneralTicketData;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  closedAt?: string | null;
  /** True while this is a saved-but-not-yet-created draft; removed automatically 48h after it was saved. */
  isDraft?: boolean;
  draftExpiresAt?: string | null;
  /** The raw, unvalidated form values of a draft, exactly as last saved. */
  draftFormData?: Record<string, unknown> | null;
}

export interface CreditCardTicketData {
  bank: string;
  /** Only the last 4 digits are ever stored. */
  cardLast4: string;
  amount: number;
  chargePercent: number;
  chargeAmount?: number;
  billDueDate?: string;
  swipeMachine?: string;
  swipeMode?: string;
}

/** An Askus Partner's month: targets, what has been brought in, and what has been earned. */
export interface PartnerPerformance {
  partner: { id: string; name: string; code: string | null; experienceYears: number | null };
  month: string; daysLeft: number; daysInMonth: number; closedItems: number; openItems: number;
  category: 'FREELANCER' | 'EXPERIENCED';
  tier: { key: string; label: string } | null;
  basicPay: number; totalTarget: number | null; totalAchieved: number; commission: number; incentive: number; earned: number;
  segments: {
    key: string; label: string; target: number | null; achieved: number; remaining: number | null; percent: number | null;
    incentive: number; incentiveRule: string | null; tracked: boolean;
  }[];
}

export interface DashboardKPIs {
  totalTickets: number;
  openTickets: number;
  /** Work items created in the last 7 days. */
  newThisWeek?: number;
  loansTickets?: number;
  expiringIn30Days: number;
  expiredPolicies: number;
  premiumCollected: number;
  pendingPayments: number;
  insuranceTickets: number;
  paymentTickets: number;
  officeTickets: number;
  otherTickets: number;
  o2TaxiTickets: number;
  generalTickets: number;
  dailyActivityTickets: number;
  supportTickets: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuthResponse {
  token: string;
  expiresAt: string;
  user: User;
}

export interface OTPResponse {
  success: boolean;
  status?: 'PENDING' | 'REJECTED';
  needs?: 'email' | 'mobile';
  channels?: ('sms' | 'email' | 'whatsapp')[];
  emailHint?: string;
  mobileHint?: string;
  whatsappFailed?: boolean;
  /** The email provider could not deliver the code; it went by SMS instead if a mobile was on file. */
  emailFailed?: boolean;
  sessionId: string;
  message: string;
}

/* ── Payment collections report ───────────────────────────────────────── */
interface CollectionItem { ticketId: string; ticketNumber: string; customerName: string }
export interface PersonCollections {
  id: string | null;
  name: string;
  achieved: number;
  pending: number;
  receipts: (CollectionItem & { amount: number; at: string })[];
  dues: (CollectionItem & { netPayable: number; collected: number; remaining: number })[];
}
/* ── What each employee and partner did in a period (Admin, Super Admin) ── */
export interface StaffPerformancePerson {
  id: string; name: string; code: string | null; group: 'Employee' | 'Partner' | 'Freelancer'; experienceYears: number | null;
  created: number; closed: number; open: number; business: number; collected: number; earned: number;
  targets: { months: number; percent: number; met: number; count: number; products: { label: string; target: number; achieved: number; percent: number }[] } | null;
  items: { ticketId: string; ticketNumber: string; customerName: string; type: string; closedAt: string; business: number }[];
}
export interface StaffPerformance { month: string; people: StaffPerformancePerson[] }

/* ── Company performance (Super Admin) ────────────────────────────────── */
export interface CompanyItem {
  ticketId: string; ticketNumber: string; customerName: string; type: string; closedAt: string;
  turnover: number; income: number | null; cashback: number; referral: number; net: number;
}
export interface CompanyPerson { id: string | null; name: string; count: number; turnover: number; income: number; cashback: number; referral: number; net: number; items: CompanyItem[] }
export interface CompanyTotals {
  month: string; closed: number; turnover: number; workIncome: number; productSales: number; otherIncome: number; income: number;
  cashback: number; referral: number; expenses: number; spent: number; net: number;
}
export interface CompanyEntryInput { kind: 'IN' | 'OUT'; entryDate: string; category: string; amount: number; party?: string; notes?: string }
export interface CompanyEntry { id: string; kind: 'IN' | 'OUT'; entryDate: string; category: string; amount: number; party: string | null; notes: string | null; createdByName: string; updatedByName: string | null }
export interface CompanyPerformance extends CompanyTotals {
  trend: CompanyTotals[];
  types: { type: string; count: number; turnover: number; income: number }[];
  expenseGroups: { category: string; amount: number }[];
  employees: CompanyPerson[]; partners: CompanyPerson[]; noCommission: CompanyItem[];
  collected: number; pending: number;
  entries: CompanyEntry[]; categories: { IN: string[]; OUT: string[] };
}
/** What an Askus Partner can earn for a referral, by vehicle. */
export interface PartnerEarnings {
  title: string; intro: string; vehicles: { name: string; detail: string; upTo: number }[]; examples: number[]; steps: string[]; notes: string[];
}
export interface ReferralItem {
  ticketId: string; ticketNumber: string; ticketType: string; status: string; customerName: string; vehicleRegNo: string | null; createdAt: string;
  amount: number | null; estimated: boolean; paid: boolean; paidOn: string | null; mode: string | null; reference: string | null;
}
export interface ReferralPartner { id: string | null; name: string; total: number; paid: number; pending: number; items: ReferralItem[] }
export interface ReferralReport { total: number; paid: number; pending: number; partners: ReferralPartner[] }
export interface CollectionReport { month: string; achieved: number; pending: number; people: PersonCollections[] }

/** The newest insurance work item on a vehicle number. An Askus Partner gets only `exists` for one they did not create. */
export interface VehicleTicket {
  exists: true;
  /** Created in the last nine months: it is opened instead of creating another. An older one fills in the new form. */
  recent: boolean;
  ticketId?: string;
  ticketNumber?: string;
  status?: TicketStatus;
  customerName?: string;
  vehicleName?: string;
  createdByName?: string | null;
  assignedToName?: string | null;
  createdAt?: string;
  /** False when this person may know about it but not open it. */
  canOpen?: boolean;
}
