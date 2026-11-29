import type { Permission, UserRole } from './types';

type Session = { role?: UserRole; permissions?: string[] } | null | undefined;

export const isAdminRole = (role?: UserRole) => role === 'SuperAdmin' || role === 'Admin';

// Super Admin and Admin are never restricted; Employees/Agents need the permission granted.
export const hasPermission = (user: Session, permission?: Permission) =>
  !permission || isAdminRole(user?.role) || Boolean(user?.permissions?.includes(permission));

export const NAV_ITEMS: { to: string; label: string; permission?: Permission; adminOnly?: boolean }[] = [
  { to: '/dashboard', label: 'Dashboard', permission: 'reports' },
  { to: '/board', label: 'Board', permission: 'tickets' },
  { to: '/tickets', label: 'Tickets', permission: 'tickets' },
  { to: '/analytics', label: 'Analytics', permission: 'reports' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/timesheet', label: 'Timesheet', permission: 'timesheet' },
  { to: '/attendance', label: 'Attendance', permission: 'timesheet' },
  { to: '/work-hours', label: 'Work hours', permission: 'timesheet' },
  // Browser presence of the people a manager is allowed to see; Employees and Agents never get this page.
  { to: '/presence', label: 'Team Presence', adminOnly: true },
  { to: '/leads', label: 'Insurance & Loan Leads' },
  { to: '/insurance-requests', label: 'Insurance Requests', permission: 'insurance' },
  { to: '/loans', label: 'Askus Financial Services', permission: 'loans' },
  { to: '/activity', label: 'Activity' },
  { to: '/renewals', label: 'Renewals', permission: 'tickets' },
  { to: '/users', label: 'User Management', adminOnly: true },
];

// Employees and Agents work only in these pages (each still needs its permission). Every other page is hidden from them.
const STAFF_PAGES = ['/tickets', '/timesheet', '/attendance'];

export const isFieldStaff = (role?: UserRole) => role === 'Employee' || role === 'Agent';

export const isPageForRole = (user: Session, pathname: string) =>
  !isFieldStaff(user?.role) || STAFF_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

export const canOpen = (user: Session, item: (typeof NAV_ITEMS)[number]) =>
  isPageForRole(user, item.to) && (item.adminOnly ? isAdminRole(user?.role) : hasPermission(user, item.permission));

// First page the user is allowed to see; null when nothing has been granted yet.
export const homePath = (user: Session) => NAV_ITEMS.find((i) => canOpen(user, i))?.to ?? null;
