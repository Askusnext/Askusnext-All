import type { AuthUser } from '../common/access';
import { toTmsRole } from '../solutions/tms-role';

/**
 * Who may do what with the petty cash ledger. Kept free of Nest and the database so the rules can be tested on
 * their own, and so every endpoint asks the same questions.
 *
 *   Employee, Admin, Super Admin: open the ledger, add entries, edit/delete what they created.
 *   Admin, Super Admin only:       edit or delete anyone's entry.
 *   Agents, Customers, product admins: no access at all.
 */
export type PettyCashRole = 'SuperAdmin' | 'Admin' | 'Employee' | null;

export function pettyCashRole(user: Pick<AuthUser, 'roles'> | null | undefined): PettyCashRole {
  if (!user?.roles?.length) return null;
  const role = toTmsRole(user.roles);
  return role === 'SuperAdmin' || role === 'Admin' || role === 'Employee' ? role : null;
}

export const canUsePettyCash = (user: Pick<AuthUser, 'roles'> | null | undefined) => pettyCashRole(user) !== null;

/** Edit or delete anyone's entry: Admin and Super Admin only. */
export const canManagePettyCash = (user: Pick<AuthUser, 'roles'> | null | undefined) => {
  const role = pettyCashRole(user);
  return role === 'SuperAdmin' || role === 'Admin';
};

/** Edit or delete one entry: the person who created it, or an Admin / Super Admin. */
export const canEditPettyCashEntry = (user: Pick<AuthUser, 'id' | 'roles'>, createdById: string) =>
  canUsePettyCash(user) && (canManagePettyCash(user) || createdById === user.id);
