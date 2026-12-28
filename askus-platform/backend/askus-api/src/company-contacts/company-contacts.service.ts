import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ActivityService } from '../activity/activity.service';
import type { AuthUser } from '../common/access';
import { toTmsRole } from '../solutions/tms-role';
import type { CompanyContactDto } from './company-contacts.dto';
import { CompanyContact } from './company-contacts.entities';

const FIELDS: [keyof CompanyContactDto, string][] = [
  ['name', 'name'], ['role', 'role'], ['company', 'company'], ['companyType', 'type'], ['purposes', 'purpose'], ['phone', 'phone'], ['altPhone', 'second phone'],
  ['email', 'email'], ['branch', 'branch'], ['ourCode', 'our code'], ['notes', 'notes'], ['isActive', 'active'],
];

/** One shared address book: every staff member reads, adds and corrects it; only an Admin deletes. Never Askus Partners. */
@Injectable()
export class CompanyContactsService {
  constructor(
    @InjectRepository(CompanyContact) private readonly contacts: Repository<CompanyContact>,
    private readonly activity: ActivityService,
  ) {}

  private assertStaff(user: AuthUser) {
    if (!['SuperAdmin', 'Admin', 'Employee'].includes(toTmsRole(user.roles))) throw new ForbiddenException('Company contacts are only for Askus staff.');
  }

  private async find(id: string) {
    const c = await this.contacts.findOneBy({ id });
    if (!c) throw new NotFoundException('This contact was deleted.');
    return c;
  }

  /** The same number twice at one company is the same person entered again. */
  private async assertNew(dto: CompanyContactDto, exceptId?: string) {
    const same = await this.contacts.createQueryBuilder('c')
      .where('c.phone = :phone AND lower(c.company) = lower(:company)', { phone: dto.phone, company: dto.company })
      .andWhere(exceptId ? 'c.id <> :exceptId' : 'true', { exceptId }).getOne();
    if (same) throw new ConflictException(`${same.name} (${same.role}) at ${same.company} already has this phone number${same.isActive ? '' : ', marked as no longer there'}.`);
  }

  private log(user: AuthUser, action: string, c: CompanyContact, summary: string) {
    return this.activity.log(user, { module: 'business', action: `company_contact.${action}`, entityType: 'company_contact', entityId: c.id, entityLabel: `${c.name}, ${c.company}`, summary });
  }

  private values(dto: CompanyContactDto) {
    return { ...dto, email: dto.email.toLowerCase(), altPhone: dto.altPhone || null, branch: dto.branch || null, ourCode: dto.ourCode || null, notes: dto.notes || null, isActive: dto.isActive ?? true };
  }

  async list(user: AuthUser) {
    this.assertStaff(user);
    return this.contacts.createQueryBuilder('c').orderBy('lower(c.company)').addOrderBy('lower(c.name)').getMany();
  }

  async create(user: AuthUser, dto: CompanyContactDto) {
    this.assertStaff(user);
    await this.assertNew(dto);
    const c = await this.contacts.save(this.contacts.create({ ...this.values(dto), createdById: user.id, createdByName: user.name }));
    await this.log(user, 'created', c, `Added company contact ${c.name} (${c.role}, ${c.company})`);
    return c;
  }

  async update(user: AuthUser, id: string, dto: CompanyContactDto) {
    this.assertStaff(user);
    const c = await this.find(id);
    await this.assertNew(dto, id);
    const next = this.values(dto);
    const changed = FIELDS.filter(([k]) => JSON.stringify(c[k] ?? null) !== JSON.stringify(next[k] ?? null)).map(([, label]) => label);
    if (!changed.length) return c;
    const saved = await this.contacts.save(Object.assign(c, next, { updatedByName: user.name }));
    await this.log(user, 'updated', saved, `Changed company contact ${saved.name} (${saved.company}): ${changed.join(', ')}`);
    return saved;
  }

  async remove(user: AuthUser, id: string) {
    if (!['SuperAdmin', 'Admin'].includes(toTmsRole(user.roles))) throw new ForbiddenException('Only an Admin can delete a contact. Mark them as no longer there instead.');
    const c = await this.find(id);
    await this.contacts.delete({ id });
    await this.log(user, 'deleted', c, `Deleted company contact ${c.name} (${c.role}, ${c.company})`);
    return { ok: true };
  }
}
