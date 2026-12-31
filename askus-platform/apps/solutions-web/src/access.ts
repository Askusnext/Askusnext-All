import type { Permission, UserRole } from './types';

type Session = { role?: UserRole; permissions?: string[] } | null | undefined;

/**
 * What a role is called on screen. The stored value stays 'Agent'; people see "Askus Partner", who has monthly targets to
 * achieve, or "Askus Partner - Freelancer", who has none.
 */
export const roleLabel = (role?: string | null, partnerCategory?: string | null) =>
  role === 'SuperAdmin' ? 'Super Admin' : role === 'Agent' ? (partnerCategory === 'FREELANCER' ? 'Askus Partner - Freelancer' : 'Askus Partner') : role ?? '';

export const isAdminRole = (role?: UserRole) => role === 'SuperAdmin' || role === 'Admin';
export const isSuperAdminRole = (role?: UserRole | string) => role === 'SuperAdmin';

// Super Admin and Admin are never restricted; Employees/Agents need the permission granted.
export const hasPermission = (user: Session, permission?: Permission) =>
  !permission || isAdminRole(user?.role) || Boolean(user?.permissions?.includes(permission));

/** The staff Documents library: Employees, Admins and Super Admins only (never Agents, customers or the public). */
export const canUseDocuments = (role?: UserRole | string) => role === 'SuperAdmin' || role === 'Admin' || role === 'Employee';

/** Team chat and calls: the same people as the Documents library (never Agents / business partners or customers). */
export const canUseChat = canUseDocuments;

/** The switch to Askus Khata (apps/khata-web): the same people again. Shopkeepers open it at /khata with their own mobile number. */
export const canUseKhata = canUseDocuments;

export const NAV_ITEMS: { to: string; label: string; permission?: Permission; adminOnly?: boolean; staffOnly?: boolean; superAdminOnly?: boolean; partnerOrAdmin?: boolean;
  /** A tab of the Work Items page, not in the side menu of anyone who can open that page. */
  workItemsTab?: string }[] = [
  { to: '/dashboard', label: 'Dashboard', permission: 'reports' },
  { to: '/board', label: 'Board', permission: 'tickets' },
  { to: '/tickets', label: 'Work Items', permission: 'tickets' },
  // Each person's own to-do list; the server gives an Askus Partner only their own customers.
  { to: '/pending-work', label: 'Pending Work', permission: 'tickets', workItemsTab: 'PendingWork' },
  { to: '/analytics', label: 'Analytics', adminOnly: true },
  // What each employee and partner did in a month: an Admin's team, everyone for a Super Admin.
  { to: '/performance', label: 'Performance', adminOnly: true },
  { to: '/calendar', label: 'Calendar' },
  { to: '/timesheet', label: 'Timesheet', permission: 'timesheet' },
  { to: '/attendance', label: 'Attendance', permission: 'timesheet' },
  // Tracked hours and live location, for managers only.
  { to: '/work-hours', label: 'Work hours', adminOnly: true },
  // Browser presence of the people a manager is allowed to see; Employees and Agents never get this page.
  { to: '/presence', label: 'Team Presence', adminOnly: true },
  { to: '/leads', label: 'Insurance & Loan Leads' },
  { to: '/insurance-requests', label: 'Insurance Requests', permission: 'insurance' },
  { to: '/loans', label: 'Askus Financial Services', permission: 'loans' },
  { to: '/activity', label: 'Activity' },
  { to: '/renewals', label: 'Renewals', permission: 'tickets' },
  // Admins, and a partner for their own; Employees do not get this page.
  { to: '/referral-commissions', label: 'Referral Commission', permission: 'tickets', partnerOrAdmin: true },
  // The bonus partners are offered: theirs to see and share, and every staff member's to hand out.
  { to: '/earning-slab', label: 'Partner Earning Slab' },
  { to: '/chat', label: 'Team Chat', staffOnly: true },
  { to: '/documents', label: 'Documents', staffOnly: true },
  { to: '/grid-details', label: 'Grid Details', staffOnly: true }, // staff only: never shown to an Askus Partner (Agent)
  { to: '/company-contacts', label: 'Company Contacts', staffOnly: true }, // whom to call at insurers and banks: never shown to an Askus Partner
  { to: '/petty-cash', label: 'Petty Cash', staffOnly: true },
  { to: '/product-orders', label: 'Product Orders', adminOnly: true },
  { to: '/users', label: 'User Management', adminOnly: true },
  // What the company earns, spends (salaries included) and keeps: the Super Admin's alone.
  { to: '/company-performance', label: 'Company Performance', superAdminOnly: true },
  // What Askus keeps out of each commission: the Super Admin's alone.
  { to: '/commission-slab', label: 'Commission Slab Rate', superAdminOnly: true },
];

export const isFieldStaff = (role?: UserRole) => role === 'Employee' || role === 'Agent';

export const canOpen = (user: Session, item: (typeof NAV_ITEMS)[number]) =>
  item.partnerOrAdmin && !isAdminRole(user?.role) && user?.role !== 'Agent' ? false : item.superAdminOnly ? isSuperAdminRole(user?.role) : item.staffOnly ? canUseDocuments(user?.role) : item.adminOnly ? isAdminRole(user?.role) : hasPermission(user, item.permission);

/** What the side menu lists. */
export const menuItems = (user: Session) => NAV_ITEMS.filter((i) => canOpen(user, i) && !(i.workItemsTab && hasPermission(user, 'tickets')));

// First page the user is allowed to see; null when nothing has been granted yet.
export const homePath = (user: Session) => NAV_ITEMS.find((i) => canOpen(user, i))?.to ?? null;
