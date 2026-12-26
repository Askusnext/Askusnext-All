import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { promises as fs } from 'fs';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { ActivityService } from '../activity/activity.service';
import { diffAmounts, type AmountSpec } from '../activity/amount-log';
import { User } from '../identity/identity.entities';
import type { AuthUser } from '../common/access';
import { canEditPettyCashEntry, canManagePettyCash, canUsePettyCash } from './petty-cash.access';
import { PettyCashEntry, type PettyCashType } from './petty-cash.entities';
import { detectReceiptType } from './petty-cash.files';
import { PettyCashStorage } from './petty-cash.storage';

export interface EntryInput {
  entryDate: string;
  type: PettyCashType;
  amount: number;
  category: string;
  employeeId: string;
  party?: string;
  remarks?: string;
}

export interface UploadedTemp {
  path: string;
  originalname: string;
  size: number;
}

const AMOUNTS: AmountSpec = { amount: ['Amount'], direction: ['Type', 'text'], entryDate: ['Date', 'text'], employeeName: ['Employee', 'text'] };
const withDirection = (e: PettyCashEntry | null) => e && { ...e, direction: e.type === 'IN' ? 'Cash in' : 'Cash out' };

const clean = (s: string | undefined | null, max: number) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return v || null;
};

@Injectable()
export class PettyCashService {
  constructor(
    @InjectRepository(PettyCashEntry) private readonly entries: Repository<PettyCashEntry>,
    private readonly files: PettyCashStorage,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly activity: ActivityService,
  ) {}

  /** Who added, changed or deleted cash, with the old and new figures. */
  private async logMoney(user: AuthUser, before: PettyCashEntry | null, after: PettyCashEntry | null) {
    const e = (after ?? before)!;
    await this.activity.logAmounts(user, { module: 'petty_cash', entityType: 'petty_cash', entityId: e.id, entityLabel: `Petty cash: ${e.category}` },
      diffAmounts(withDirection(before), withDirection(after), AMOUNTS));
  }

  // ───────────────────────── guards ─────────────────────────

  private assertStaff(user: AuthUser) {
    if (!canUsePettyCash(user)) throw new ForbiddenException('Petty cash is only for Askus staff.');
  }

  private assertEditor(user: AuthUser, createdById: string) {
    this.assertStaff(user);
    if (!canEditPettyCashEntry(user, createdById)) throw new ForbiddenException('You can only edit or delete what you added.');
  }

  private async entryOrFail(id: string, withKey = false) {
    const qb = this.entries.createQueryBuilder('e').where('e.id = :id', { id });
    if (withKey) qb.addSelect('e.receiptKey');
    const entry = await qb.getOne();
    if (!entry) throw new NotFoundException('Entry not found.');
    return entry;
  }

  private view(e: PettyCashEntry, user: AuthUser) {
    const { receiptKey, ...rest } = e;
    return {
      ...rest,
      hasReceipt: Boolean(receiptKey) || Boolean(e.receiptFileName),
      canEdit: canEditPettyCashEntry(user, e.createdById),
      canDelete: canEditPettyCashEntry(user, e.createdById),
    };
  }

  // ───────────────────────── staff ─────────────────────────

  private nameOf(u: User) {
    return clean(u.fullName || u.email || u.mobile, 120) ?? 'Staff';
  }

  /** Active Askus staff who can be named on an entry. Agents and customers are never listed. */
  async staff(user: AuthUser) {
    this.assertStaff(user);
    const people = await this.users.createQueryBuilder('u')
      .where('u.isActive = true')
      .andWhere('(u.roles LIKE :employee OR u.roles LIKE :admin)', { employee: '%EMPLOYEE%', admin: '%ADMIN%' })
      .getMany();
    return people
      .filter((p) => canUsePettyCash(p))
      .map((p) => ({ id: p.id, name: this.nameOf(p) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private async employeeOrFail(id: string) {
    const person = await this.users.findOne({ where: { id, isActive: true } });
    if (!person || !canUsePettyCash(person)) throw new BadRequestException('Select an active Askus employee.');
    return { employeeId: person.id, employeeName: this.nameOf(person) };
  }

  // ───────────────────────── reading ─────────────────────────

  /** Entries in the range (inclusive), each with the running balance up to and including it, newest first. */
  async list(user: AuthUser, from?: string, to?: string, type?: PettyCashType) {
    this.assertStaff(user);
    // The whole ledger decides the opening balance for the range, even when a date filter is applied.
    const all = await this.entries.find({ order: { entryDate: 'ASC', createdAt: 'ASC' } });
    let running = 0;
    const withBalance = all.map((e) => {
      running += e.type === 'IN' ? e.amount : -e.amount;
      return { entry: e, runningBalance: running };
    });
    const totalIn = all.filter((e) => e.type === 'IN').reduce((s, e) => s + e.amount, 0);
    const totalOut = all.filter((e) => e.type === 'OUT').reduce((s, e) => s + e.amount, 0);
    const filtered = withBalance.filter(
      (r) => (!from || r.entry.entryDate >= from) && (!to || r.entry.entryDate <= to) && (!type || r.entry.type === type),
    );
    filtered.reverse();
    return {
      entries: filtered.map(({ entry, runningBalance }) => ({ ...this.view(entry, user), runningBalance })),
      summary: { totalIn, totalOut, balance: totalIn - totalOut },
    };
  }

  async receiptStream(user: AuthUser, id: string) {
    this.assertStaff(user);
    const entry = await this.entryOrFail(id, true);
    if (!entry.receiptKey) throw new NotFoundException('No receipt attached to this entry.');
    const stream = await this.files.read(entry.receiptKey, entry.receiptFileName ?? 'receipt');
    return { stream, mime: entry.receiptMimeType ?? 'application/octet-stream', fileName: entry.receiptFileName ?? 'receipt' };
  }

  // ───────────────────────── writing ─────────────────────────

  private validate(input: EntryInput) {
    if (!Number.isFinite(input.amount) || input.amount <= 0) throw new BadRequestException('Amount must be greater than 0.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.entryDate)) throw new BadRequestException('Enter a valid date.');
    if (!clean(input.category, 60)) throw new BadRequestException('Category is required.');
  }

  private async storeReceipt(file: UploadedTemp) {
    const head = Buffer.alloc(16);
    const fh = await fs.open(file.path, 'r');
    try {
      await fh.read(head, 0, 16, 0);
    } finally {
      await fh.close();
    }
    const type = detectReceiptType(file.originalname, head, file.size);
    const key = `petty-cash/${randomUUID()}/${randomUUID()}.${type.ext}`;
    await this.files.put(key, file.path, type.mime, file.size);
    return { key, mime: type.mime, fileName: clean(file.originalname, 200) ?? `receipt.${type.ext}` };
  }

  async create(user: AuthUser, input: EntryInput, file?: UploadedTemp) {
    this.assertStaff(user);
    this.validate(input);
    const employee = await this.employeeOrFail(input.employeeId);
    const receipt = file ? await this.storeReceipt(file) : null;
    const entry = this.entries.create({
      entryDate: input.entryDate,
      type: input.type,
      amount: input.amount,
      category: clean(input.category, 60)!,
      ...employee,
      party: clean(input.party, 120),
      remarks: clean(input.remarks, 2000),
      receiptKey: receipt?.key ?? null,
      receiptFileName: receipt?.fileName ?? null,
      receiptMimeType: receipt?.mime ?? null,
      createdById: user.id,
      createdByName: user.name,
    });
    const saved = await this.entries.save(entry);
    await this.logMoney(user, null, saved);
    return this.view(saved, user);
  }

  async update(user: AuthUser, id: string, input: Partial<EntryInput>, file?: UploadedTemp, removeReceipt?: boolean) {
    const entry = await this.entryOrFail(id, true);
    this.assertEditor(user, entry.createdById);
    const merged: EntryInput = {
      entryDate: input.entryDate ?? entry.entryDate,
      type: input.type ?? entry.type,
      amount: input.amount ?? entry.amount,
      category: input.category ?? entry.category,
      employeeId: input.employeeId ?? entry.employeeId ?? '',
      party: input.party ?? entry.party ?? undefined,
      remarks: input.remarks ?? entry.remarks ?? undefined,
    };
    this.validate(merged);
    const before = { ...entry };
    // Looked up only when it changes, so an old entry stays editable after that person has left.
    if (merged.employeeId !== entry.employeeId) Object.assign(entry, await this.employeeOrFail(merged.employeeId));
    if (file) {
      await this.files.remove(entry.receiptKey);
      const receipt = await this.storeReceipt(file);
      entry.receiptKey = receipt.key;
      entry.receiptFileName = receipt.fileName;
      entry.receiptMimeType = receipt.mime;
    } else if (removeReceipt) {
      await this.files.remove(entry.receiptKey);
      entry.receiptKey = null;
      entry.receiptFileName = null;
      entry.receiptMimeType = null;
    }
    entry.entryDate = merged.entryDate;
    entry.type = merged.type;
    entry.amount = merged.amount;
    entry.category = clean(merged.category, 60)!;
    entry.party = clean(merged.party, 120);
    entry.remarks = clean(merged.remarks, 2000);
    entry.updatedById = user.id;
    entry.updatedByName = user.name;
    const saved = await this.entries.save(entry);
    await this.logMoney(user, before, saved);
    return this.view(saved, user);
  }

  async delete(user: AuthUser, id: string) {
    const entry = await this.entryOrFail(id, true);
    this.assertEditor(user, entry.createdById);
    await this.files.remove(entry.receiptKey);
    await this.entries.delete({ id });
    await this.logMoney(user, entry, null);
    return { ok: true };
  }
}
