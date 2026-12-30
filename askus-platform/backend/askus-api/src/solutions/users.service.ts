import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import { AuthUser } from '../common/access';
import { EXCEL_EXT } from '../common/excel';
import { normalizeIdentifier } from '../common/identifier';
import { PERMISSIONS, Role } from '../common/roles';
import { AuditService } from '../audit/audit.service';
import { User } from '../identity/identity.entities';
import { StorageService } from '../storage/storage.service';
import { StaffHierarchyService } from './staff-hierarchy.service';
import { StaffRole, TmsRole, toTmsRole } from './tms-role';

// Re-exported so existing imports from './users.service' keep working.
export type { TmsRole, StaffRole };
export { toTmsRole };

const FROM_TMS: Record<StaffRole, Role> = {
  Admin: Role.Admin,
  Employee: Role.Employee,
  Agent: Role.Agent,
};

const AADHAAR_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf', ...EXCEL_EXT };
const AADHAAR_MAX_BYTES = 5 * 1024 * 1024;
const AADHAAR_KEY = /^aadhaar\/[0-9a-f-]{36}\.(jpg|png|pdf|xlsx?)$/;
const PAN_NUMBER = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PAN_KEY = /^pan\/[0-9a-f-]{36}\.(jpg|png|pdf|xlsx?)$/;

/** Keeps the extension, so a downloaded Excel file opens in Excel. */
const idFileName = (what: string, id: string, key: string) => `${what}-${id}.${key.split('.').pop()}`;

const maskPan = (n: string) => `${n.slice(0, 2)}******${n.slice(-2)}`;

export const toTmsUser = (u: User) => ({
  id: u.id,
  name: u.fullName ?? u.email ?? u.mobile ?? 'User',
  firstName: u.firstName,
  lastName: u.lastName,
  age: u.age,
  email: u.email,
  mobile: u.mobile,
  userCode: u.userCode,
  partnerCategory: u.partnerCategory,
  experienceYears: u.experienceYears,
  role: toTmsRole(u.roles),
  permissions: u.permissions ?? [],
  hasAadhaar: !!u.aadhaarKey && !!u.aadhaarBackKey,
  hasPan: !!u.panKey && !!u.panBackKey,
  panMasked: u.panNumber ? maskPan(u.panNumber) : null,
  approvalStatus: u.approvalStatus,
  createdBy: u.createdBy,
  reportingAdminId: u.reportingAdminId,
  branchId: 'branch-001',
});

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly hierarchy: StaffHierarchyService,
  ) {}

  async findById(id: string) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Not found');
    return toTmsUser(user);
  }

  // Super Admin may manage Admins, Employees and Agents; Admin only Employees and Agents.
  private assignable(actor: AuthUser): StaffRole[] {
    return actor.roles.includes(Role.SuperAdmin) ? ['Admin', 'Employee', 'Agent'] : ['Employee', 'Agent'];
  }

  private async getManaged(actor: AuthUser, id: string, allowRequest = false) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Not found');
    if (allowRequest && user.approvalStatus === 'PENDING' && user.roles.every((r) => r === Role.Customer)) return user;
    const role = toTmsRole(user.roles);
    if (role === 'SuperAdmin' || role === 'Customer' || !this.assignable(actor).includes(role)) {
      throw new ForbiddenException('You cannot manage this user');
    }
    // An Admin reaches only their own reports, or staff they created themselves (not yet assigned). Other Admins' people look absent.
    if (!actor.roles.includes(Role.SuperAdmin) && user.reportingAdminId !== actor.id && user.createdBy !== actor.id) {
      throw new NotFoundException('Not found');
    }
    return user;
  }

  private cleanPermissions(role: StaffRole, permissions?: string[]) {
    if (role === 'Admin') return [];
    const bad = (permissions ?? []).filter((p) => !(PERMISSIONS as readonly string[]).includes(p));
    if (bad.length) throw new BadRequestException(`Unknown permission: ${bad.join(', ')}`);
    return [...new Set(permissions ?? [])];
  }

  async findStaff(actor: AuthUser) {
    const me = await this.hierarchy.viewer(actor);
    if (!me) throw new ForbiddenException();
    // Employees/Agents holding the 'users' permission see only themselves; peers are not exposed.
    if (me.role === 'Employee' || me.role === 'Agent') return (await this.users.find({ where: { id: me.id } })).map(toTmsUser);
    const roles = this.assignable(actor).map((r) => FROM_TMS[r]);
    const qb = this.users
      .createQueryBuilder('u')
      .where("(u.isActive = true OR u.approvalStatus = 'PENDING')")
      .andWhere(
        '(' + roles.map((_, i) => `u.roles LIKE :r${i}`).join(' OR ') + ` OR u.approvalStatus = 'PENDING')`,
        Object.fromEntries(roles.map((r, i) => [`r${i}`, `%${r}%`])),
      );
    // An Admin sees their own reports, people they created, and pending access requests to review; never other Admins' teams.
    if (me.role === 'Admin') qb.andWhere("(u.reportingAdminId = :me OR u.createdBy = :me OR u.approvalStatus = 'PENDING')", { me: me.id });
    const rows = await qb.orderBy('u.createdAt', 'ASC').getMany();
    return rows.map(toTmsUser);
  }

  /** Signed upload URL for a private Aadhaar document; the returned key is then passed to create(). */
  aadhaarUploadUrl(body: { contentType: string; size: number }) {
    return this.documentUploadUrl('aadhaar', 'Aadhaar', body);
  }

  panUploadUrl(body: { contentType: string; size: number }) {
    return this.documentUploadUrl('pan', 'PAN', body);
  }

  private documentUploadUrl(prefix: 'aadhaar' | 'pan', label: string, body: { contentType: string; size: number }) {
    const ext = AADHAAR_TYPES[body.contentType];
    if (!ext) throw new BadRequestException(`${label} must be a JPG, PNG, PDF or Excel file`);
    if (body.size > AADHAAR_MAX_BYTES) throw new BadRequestException(`${label} file must be 5 MB or smaller`);
    const key = `${prefix}/${randomUUID()}.${ext}`;
    return { key, uploadUrl: this.storage.signUpload(key, body.contentType, body.size) };
  }

  async aadhaarDownloadUrl(actor: AuthUser, id: string) {
    const user = await this.getManaged(actor, id, true);
    if (!user.aadhaarKey) throw new NotFoundException('No Aadhaar uploaded');
    await this.audit.log({ actorId: actor.id, action: 'staff.aadhaar.view', resource: `user:${id}` });
    return {
      frontUrl: this.storage.signDownload(user.aadhaarKey, idFileName('aadhaar-front', id, user.aadhaarKey)),
      backUrl: user.aadhaarBackKey ? this.storage.signDownload(user.aadhaarBackKey, idFileName('aadhaar-back', id, user.aadhaarBackKey)) : null,
    };
  }

  private cleanPanNumber(raw: string) {
    const pan = raw.trim().toUpperCase();
    if (!PAN_NUMBER.test(pan)) throw new BadRequestException('Enter a valid PAN number (for example ABCDE1234F)');
    return pan;
  }

  // The key must come from pan-upload-url and not already belong to anyone, so one user's file cannot be claimed or deleted via another.
  private async assertPanKeyFree(key: string, exceptUserId?: string) {
    if (!PAN_KEY.test(key)) throw new BadRequestException('Upload the PAN image first');
    const owner = await this.users.findOne({ where: [{ panKey: key }, { panBackKey: key }] });
    if (owner && owner.id !== exceptUserId) throw new ConflictException('This PAN image is already in use');
  }

  /** Full PAN number and signed links to its front/back images; Admin/Super Admin only, and audited. */
  async panDetails(actor: AuthUser, id: string) {
    const user = await this.getManaged(actor, id);
    await this.audit.log({ actorId: actor.id, action: 'staff.pan.view', resource: `user:${id}` });
    return {
      panNumber: user.panNumber,
      url: user.panKey ? this.storage.signDownload(user.panKey, idFileName('pan-front', id, user.panKey)) : null,
      backUrl: user.panBackKey ? this.storage.signDownload(user.panBackKey, idFileName('pan-back', id, user.panBackKey)) : null,
    };
  }

  async updatePan(actor: AuthUser, id: string, body: { panNumber?: string; panKey?: string; panBackKey?: string }) {
    const user = await this.getManaged(actor, id);
    if (body.panNumber === undefined && body.panKey === undefined && body.panBackKey === undefined) {
      throw new BadRequestException('Nothing to update');
    }

    if (body.panNumber !== undefined) user.panNumber = this.cleanPanNumber(body.panNumber);
    const replaced: string[] = [];
    if (body.panKey !== undefined && body.panKey !== user.panKey) {
      await this.assertPanKeyFree(body.panKey, id);
      if (user.panKey) replaced.push(user.panKey);
      user.panKey = body.panKey;
    }
    if (body.panBackKey !== undefined && body.panBackKey !== user.panBackKey) {
      await this.assertPanKeyFree(body.panBackKey, id);
      if (user.panBackKey) replaced.push(user.panBackKey);
      user.panBackKey = body.panBackKey;
    }
    await this.users.save(user);
    await Promise.all(replaced.map((key) => this.storage.delete(key)));
    await this.audit.log({ actorId: actor.id, action: 'staff.pan.update', resource: `user:${id}` });
    return toTmsUser(user);
  }

  async deletePan(actor: AuthUser, id: string) {
    const user = await this.getManaged(actor, id);
    // Remove the stored files first: if that fails nothing has changed and the delete can be retried.
    await Promise.all([user.panKey, user.panBackKey].filter((k): k is string => !!k).map((k) => this.storage.delete(k)));
    user.panNumber = null;
    user.panKey = null;
    user.panBackKey = null;
    await this.users.save(user);
    await this.audit.log({ actorId: actor.id, action: 'staff.pan.delete', resource: `user:${id}` });
    return toTmsUser(user);
  }

  /** ASSP super admin, ASAD admin, ASEM employee, ASPA Askus Partner; `sequence` is the number series behind each. */
  private codeSeries(roles: Role[]) {
    if (roles.includes(Role.SuperAdmin)) return { prefix: 'ASSP', sequence: 'sa' };
    if (roles.includes(Role.Admin)) return { prefix: 'ASAD', sequence: 'ad' };
    if (roles.includes(Role.Employee)) return { prefix: 'ASEM', sequence: 'em' };
    if (roles.includes(Role.Agent)) return { prefix: 'ASPA', sequence: 'ap' };
    return null;
  }

  /** The next free code for the person's role, for example ASPA000001. */
  private async nextUserCode(roles: Role[]): Promise<string | null> {
    const series = this.codeSeries(roles);
    if (!series) return null;
    const [row] = await this.users.query(`select nextval('identity.user_code_${series.sequence}_seq') as n`);
    return `${series.prefix}${String(row.n).padStart(6, '0')}`;
  }

  /**
   * A code matches the role: someone who moves from employee to partner gets the next ASPA number in place of their ASEM one.
   * A number is never handed to anyone else afterwards.
   */
  private async ensureUserCode(user: User) {
    const series = this.codeSeries(user.roles);
    if (series && !user.userCode?.startsWith(series.prefix)) user.userCode = await this.nextUserCode(user.roles);
  }

  /** An Askus Partner is a freelancer or an experienced partner; experience (whole years) sets the target. Anyone else has neither. */
  private partnerProfile(role: StaffRole | undefined, category?: 'FREELANCER' | 'EXPERIENCED', years?: number) {
    if (role !== 'Agent') return { partnerCategory: null, experienceYears: null };
    const experienced = category === 'EXPERIENCED';
    return { partnerCategory: category ?? 'FREELANCER', experienceYears: experienced ? Math.max(0, Math.min(60, Math.floor(years ?? 0))) : null };
  }

  /** A person can be a customer and a partner (or staff) at once: giving them a role keeps their customer side. */
  private rolesWith(current: Role[] | undefined, role: StaffRole): Role[] {
    return current?.includes(Role.Customer) ? [Role.Customer, FROM_TMS[role]] : [FROM_TMS[role]];
  }

  /**
   * The mobile and email must be free, with one exception: a person who already signed up as a customer is given the staff or
   * partner role on that same account, and stays a customer too. Only the Super Admin can do that, because an Admin's addition waits for approval.
   */
  private async customerToUpgrade(isSuper: boolean, mobile: string, email: string): Promise<User | null> {
    const byMobile = await this.users.findOne({ where: { mobile } });
    const byEmail = await this.users.findOne({ where: { email } });
    const taken = (what: string) => new ConflictException(`This ${what} is already registered to another user`);
    if (byMobile && byEmail && byMobile.id !== byEmail.id) throw taken('email');
    const existing = byMobile ?? byEmail;
    if (!existing) return null;
    if (!existing.isActive || existing.roles.some((r) => r !== Role.Customer)) throw taken(byMobile ? 'mobile number' : 'email');
    if (!isSuper) throw new ConflictException('This person already has a customer account. Ask the Super Admin to add them.');
    return existing;
  }

  async create(
    actor: AuthUser,
    body: {
      name: string;
      email: string;
      mobile: string;
      role: StaffRole;
      aadhaarKey: string;
      aadhaarBackKey: string;
      panNumber: string;
      panKey: string;
      panBackKey: string;
      permissions?: string[];
      password?: string;
      partnerCategory?: 'FREELANCER' | 'EXPERIENCED';
      experienceYears?: number;
    },
  ) {
    if (!this.assignable(actor).includes(body.role)) throw new ForbiddenException(`You cannot create a ${body.role}`);
    if (!AADHAAR_KEY.test(body.aadhaarKey)) throw new BadRequestException('Upload the Aadhaar front image first');
    if (!AADHAAR_KEY.test(body.aadhaarBackKey)) throw new BadRequestException('Upload the Aadhaar back image first');
    const panNumber = this.cleanPanNumber(body.panNumber);
    await this.assertPanKeyFree(body.panKey);
    await this.assertPanKeyFree(body.panBackKey);
    const isSuper = actor.roles.includes(Role.SuperAdmin);
    const permissions = this.cleanPermissions(body.role, body.permissions);
    const email = normalizeIdentifier(body.email);
    if (!body.mobile?.trim()) throw new BadRequestException('A mobile number is required');
    const mobile = normalizeIdentifier(body.mobile);
    const customer = await this.customerToUpgrade(isSuper, mobile, email);

    const user = await this.users.save(
      Object.assign(customer ?? this.users.create(), {
        fullName: body.name,
        email,
        mobile,
        userCode: await this.nextUserCode([FROM_TMS[body.role]]),
        ...this.partnerProfile(body.role, body.partnerCategory, body.experienceYears),
        // The person proves both contacts with an OTP on each at their first sign-in.
        emailVerifiedAt: null,
        mobileVerifiedAt: null,
        roles: this.rolesWith(customer?.roles, body.role),
        permissions,
        aadhaarKey: body.aadhaarKey,
        aadhaarBackKey: body.aadhaarBackKey,
        panNumber,
        panKey: body.panKey,
        panBackKey: body.panBackKey,
        createdBy: actor.id,
        // Admins need a Super Admin's sign-off; Super Admin creations are live immediately.
        approvalStatus: isSuper ? 'APPROVED' : 'PENDING',
        isActive: isSuper,
        // A customer's password and signed-in sessions must not carry over into a staff account.
        ...(customer ? { passwordHash: null } : {}),
      } satisfies Partial<User>),
    );
    if (customer) await this.users.query('update identity.sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [user.id]);
    await this.audit.log({
      actorId: actor.id,
      action: isSuper ? 'staff.create' : 'staff.request',
      resource: `user:${user.id}`,
      metadata: { role: body.role, ...(customer ? { fromCustomer: true } : {}) },
    });
    return toTmsUser(user);
  }

  /** Super Admin only: staff created by Admins that are waiting for sign-off. */
  async findPending() {
    const rows = await this.users.find({ where: { approvalStatus: 'PENDING' }, order: { createdAt: 'ASC' } });
    return rows.map(toTmsUser);
  }

  /**
   * Approve or reject a pending account. Staff an Admin created need a Super Admin; a self-service
   * access request (a Customer who asked for staff access) can be reviewed by an Admin too, and
   * approval picks the role and permissions.
   */
  async review(actor: AuthUser, id: string, approve: boolean, body: { role?: StaffRole; permissions?: string[]; partnerCategory?: 'FREELANCER' | 'EXPERIENCED'; experienceYears?: number } = {}) {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Not found');
    if (user.approvalStatus !== 'PENDING') throw new BadRequestException('This request is not pending');

    const selfRequest = !user.createdBy && user.roles.every((r) => r === Role.Customer);
    if (!selfRequest && !actor.roles.includes(Role.SuperAdmin)) {
      throw new ForbiddenException('Only a Super Admin can review this account');
    }

    if (selfRequest && approve) {
      if (!body.role) throw new BadRequestException('Choose a role for this person');
      if (!this.assignable(actor).includes(body.role)) throw new ForbiddenException(`You cannot assign ${body.role}`);
      user.roles = this.rolesWith(user.roles, body.role);
      user.permissions = this.cleanPermissions(body.role, body.permissions);
      Object.assign(user, this.partnerProfile(body.role, body.partnerCategory, body.experienceYears));
      user.isActive = true;
    } else if (!selfRequest) {
      user.isActive = approve;
    }
    user.approvalStatus = approve ? 'APPROVED' : 'REJECTED';
    if (approve) await this.ensureUserCode(user);
    await this.users.save(user);
    await this.audit.log({
      actorId: actor.id,
      action: approve ? 'staff.approve' : 'staff.reject',
      resource: `user:${id}`,
      metadata: approve && selfRequest ? { role: body.role } : undefined,
    });
    return toTmsUser(user);
  }

  /** Self-service: a signed-in Customer asks for staff access. An Admin reviews it. */
  async requestAccess(
    actor: AuthUser,
    body: { firstName: string; lastName: string; email?: string; mobile?: string; aadhaarKey?: string },
  ) {
    const user = await this.users.findOne({ where: { id: actor.id } });
    if (!user) throw new NotFoundException('Not found');
    if (user.roles.some((r) => r !== Role.Customer)) throw new BadRequestException('You already have staff access');
    if (user.approvalStatus === 'PENDING') throw new BadRequestException('Your request is already being reviewed');
    if (body.aadhaarKey && !AADHAAR_KEY.test(body.aadhaarKey)) throw new BadRequestException('Upload the Aadhaar document first');

    // The identity they signed in with is already verified by OTP; only fill in what is missing.
    if (!user.email) {
      if (!body.email) throw new BadRequestException('Enter your email address');
      const email = normalizeIdentifier(body.email);
      if (await this.users.findOne({ where: { email } })) throw new ConflictException('This email is already registered');
      user.email = email;
    }
    if (!user.mobile && body.mobile) {
      const mobile = normalizeIdentifier(body.mobile);
      if (await this.users.findOne({ where: { mobile } })) throw new ConflictException('This mobile number is already registered');
      user.mobile = mobile;
    }
    user.firstName = body.firstName;
    user.lastName = body.lastName;
    user.fullName = `${body.firstName} ${body.lastName}`;
    if (body.aadhaarKey) user.aadhaarKey = body.aadhaarKey;
    user.approvalStatus = 'PENDING';
    await this.users.save(user);
    await this.audit.log({ actorId: actor.id, action: 'staff.access_request', resource: `user:${user.id}` });
    return toTmsUser(user);
  }

  async setPermissions(actor: AuthUser, id: string, permissions: string[]) {
    const user = await this.getManaged(actor, id);
    user.permissions = this.cleanPermissions(toTmsRole(user.roles) as StaffRole, permissions);
    await this.users.save(user);
    await this.audit.log({
      actorId: actor.id,
      action: 'staff.permissions',
      resource: `user:${id}`,
      metadata: { permissions: user.permissions },
    });
    return toTmsUser(user);
  }

  // Like assertPanKeyFree: one user's file cannot be claimed (and later deleted) through another.
  private async assertAadhaarKeyFree(key: string, exceptUserId: string) {
    if (!AADHAAR_KEY.test(key)) throw new BadRequestException('Upload the Aadhaar image first');
    const owner = await this.users.findOne({ where: [{ aadhaarKey: key }, { aadhaarBackKey: key }] });
    if (owner && owner.id !== exceptUserId) throw new ConflictException('This Aadhaar image is already in use');
  }

  async update(
    actor: AuthUser,
    id: string,
    body: { firstName?: string; lastName?: string; age?: number | null; email?: string; mobile?: string; role?: StaffRole; aadhaarKey?: string; aadhaarBackKey?: string; partnerCategory?: 'FREELANCER' | 'EXPERIENCED'; experienceYears?: number },
  ) {
    const user = await this.getManaged(actor, id);
    if (body.role && !this.assignable(actor).includes(body.role)) throw new ForbiddenException(`You cannot assign ${body.role}`);
    if (body.firstName != null || body.lastName != null) {
      const firstName = body.firstName ?? user.firstName;
      const lastName = body.lastName ?? user.lastName;
      if (!firstName || !lastName) throw new BadRequestException('Enter both the first and last name');
      user.firstName = firstName;
      user.lastName = lastName;
      user.fullName = `${firstName} ${lastName}`;
    }
    if (body.age !== undefined) user.age = body.age;
    if (body.email != null) {
      const email = normalizeIdentifier(body.email);
      if (email !== user.email) {
        if (await this.users.findOne({ where: { email } })) throw new ConflictException('This email is already registered');
        // Same rule as the mobile: a changed contact has to be proven again by OTP.
        user.emailVerifiedAt = null;
        user.email = email;
      }
    }
    if (body.mobile !== undefined) {
      const mobile = normalizeIdentifier(body.mobile);
      // A changed number is unproven, so the next sign-in asks for an OTP on both contacts again.
      if (mobile !== user.mobile) {
        if (await this.users.findOne({ where: { mobile } })) throw new ConflictException('This mobile number is already registered');
        user.mobileVerifiedAt = null;
        user.mobile = mobile;
      }
    }
    const replaced: string[] = [];
    for (const field of ['aadhaarKey', 'aadhaarBackKey'] as const) {
      const key = body[field];
      if (key == null || key === user[field]) continue;
      await this.assertAadhaarKeyFree(key, id);
      const old = user[field];
      if (old) replaced.push(old);
      user[field] = key;
    }
    const wasAdmin = toTmsRole(user.roles) === 'Admin';
    if (body.role) {
      user.roles = this.rolesWith(user.roles, body.role);
      if (body.role === 'Admin') user.permissions = [];
    }
    // The partner's category and experience: set when given, and cleared if the person is no longer a partner.
    const nowPartner = user.roles.includes(Role.Agent);
    if (!nowPartner) { user.partnerCategory = null; user.experienceYears = null; }
    else if (body.partnerCategory !== undefined || body.experienceYears !== undefined || body.role === 'Agent') {
      const p = this.partnerProfile('Agent', body.partnerCategory ?? user.partnerCategory ?? undefined, body.experienceYears ?? user.experienceYears ?? undefined);
      user.partnerCategory = p.partnerCategory; user.experienceYears = p.experienceYears;
    }
    await this.ensureUserCode(user);
    const saved = await this.users.save(user);
    await Promise.all(replaced.map((key) => this.storage.delete(key)));
    await this.audit.log({ actorId: actor.id, action: 'staff.update', resource: `user:${id}`, metadata: { fields: Object.keys(body).filter((k) => body[k as keyof typeof body] !== undefined) } });
    // Only Employees/Agents report to an Admin. Becoming an Admin drops the person's own Admin; ceasing to be one drops their reports.
    if (body.role === 'Admin') await this.hierarchy.clearLinks(actor.id, { subjectId: id }, 'Role changed to Admin');
    if (wasAdmin && body.role && body.role !== 'Admin') await this.hierarchy.clearLinks(actor.id, { adminId: id }, 'Admin role removed');
    return toTmsUser(saved);
  }

  async deactivate(actor: AuthUser, id: string) {
    await this.getManaged(actor, id);
    await this.users.update({ id }, { isActive: false });
    await this.audit.log({ actorId: actor.id, action: 'staff.deactivate', resource: `user:${id}` });
    // A disabled Admin's reports become unassigned (audited), and a disabled person leaves their Admin's team.
    await this.hierarchy.clearLinks(actor.id, { adminId: id }, 'Admin deactivated');
    await this.hierarchy.clearLinks(actor.id, { subjectId: id }, 'Staff member deactivated');
    return { message: 'User deactivated' };
  }
}
