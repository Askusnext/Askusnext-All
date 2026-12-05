import type { AuthUser } from '../common/access';
import { toTmsRole } from '../solutions/tms-role';

/**
 * Who may do what in the staff Documents library. Kept free of Nest and the database so the rules can be tested
 * on their own, and so every endpoint asks the same questions.
 *
 *   Employee, Admin, Super Admin: open the library, create folders and documents, edit what they created.
 *   Admin, Super Admin only:       delete, download (original file), copy text, edit anyone's work.
 *   Agents, Customers, product admins: no access at all.
 */
export type DocRole = 'SuperAdmin' | 'Admin' | 'Employee' | null;

export function docRole(user: Pick<AuthUser, 'roles'> | null | undefined): DocRole {
  if (!user?.roles?.length) return null;
  const role = toTmsRole(user.roles);
  return role === 'SuperAdmin' || role === 'Admin' || role === 'Employee' ? role : null;
}

export const canUseDocuments = (user: Pick<AuthUser, 'roles'> | null | undefined) => docRole(user) !== null;

/** Delete, download and copy: Admin and Super Admin only. */
export const canManageDocuments = (user: Pick<AuthUser, 'roles'> | null | undefined) => {
  const role = docRole(user);
  return role === 'SuperAdmin' || role === 'Admin';
};

/** Edit a folder or document: the person who created it, or an Admin / Super Admin. */
export const canEditDocument = (user: Pick<AuthUser, 'id' | 'roles'>, createdById: string) =>
  canUseDocuments(user) && (canManageDocuments(user) || createdById === user.id);

/** What the viewer is allowed to do with one document; the screens use this to show or hide buttons. */
export const documentRights = (user: Pick<AuthUser, 'id' | 'roles'>, createdById: string) => ({
  canEdit: canEditDocument(user, createdById),
  canDelete: canManageDocuments(user),
  canDownload: canManageDocuments(user),
  canCopy: canManageDocuments(user),
});
