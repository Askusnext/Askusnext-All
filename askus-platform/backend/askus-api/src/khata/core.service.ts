import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { EntityManager } from 'typeorm';
import { Db, Row, shopScope } from './common/db';
import { Storage } from './common/storage';
import { webUrl } from './common/settings';
import { niceDay, rupees, todayIST } from './common/util';
import { AuthUser } from './login';
import { Ctx, PERMISSIONS, allowed } from './access';
import { BusinessDto, BusinessPatch, CashDto, CashQuery, ClosingDto, EntryDto, MemberDto, MemberPatch, NewPartyDto, PageQuery, PartyPatch, PartyQuery, RemindDto, RoleDto, ShareDto } from './dto';
import { PlansService } from './plans.service';

export const PAGE = 50;
/** Money out that is a real cost of running the shop, not money moved around or paid for stock. */
export const IS_EXPENSE = `direction='OUT' AND source IN ('MANUAL','STAFF','CLOSING') AND COALESCE(category,'') NOT IN ('Owner withdrawal','Loan repayment','Bank deposit','Supplier payment','Purchase')`;
export const SIGNED = `CASE e.kind WHEN 'GAVE' THEN e.amount_paise ELSE -e.amount_paise END`;
/** Text for a "contains" search, or null when nothing was typed. */
export const like = (q?: string) => (q?.trim() ? `%${q.trim().replace(/[\\%_]/g, '\\$&')}%` : null);
/** When a customer should pay: the date the shop agreed with them, or else the due date of their oldest unpaid bill. */
export const DUE_ON = 'COALESCE(p.due_date, p.bill_due_on)';
/** One row per party with its balance: positive means they owe the shop. Both are kept by a trigger on the ledger. */
export const PARTY_SELECT = `
  SELECT p.id, p.business_id, p.type, p.name, p.mobile, p.address, p.gstin, p.state_code, p.notes, p.credit_limit_paise, ${DUE_ON} AS due_date, p.due_date AS promised_on, p.share_token, p.share_expires_on, p.share_pin_hash IS NOT NULL AS share_has_pin,
    p.price_list_id, p.auto_remind, p.tags, p.balance_paise, p.last_entry_at, p.created_at, p.updated_at, p.archived_at,
    (SELECT max(r.created_at) FROM khata.reminders r WHERE r.party_id=p.id AND r.status NOT IN ('READY','QUEUED','FAILED')) AS last_reminded_at
  FROM khata.parties p WHERE p.business_id=$1`;

/** The save broke a "must be unique" rule; with a name, that very rule. */
export const isUnique = (e: unknown, rule?: string) => {
  const d = ((e as { driverError?: object }).driverError ?? e) as { code?: string; constraint?: string };
  return d.code === '23505' && (!rule || d.constraint === rule);
};

@Injectable()
export class CoreService {
  constructor(readonly db: Db, private readonly config: ConfigService, private readonly storage: Storage, private readonly plans: PlansService) {}

  log(c: Ctx, action: string, summary: string, m?: EntityManager) {
    return this.db.insert('khata.activity', { businessId: c.bid, userId: c.uid, action, summary: `${summary.slice(0, 240)}${c.via ? ` (through ${c.via})` : ''}` }, m);
  }

  // ── Shops ──
  async myShops(uid: string) {
    // Shops that added this person's number to their team before they first signed in, here or in another Askus app.
    await this.db.q(`UPDATE khata.members m SET user_id=u.id FROM identity.users u WHERE u.id=$1 AND u.mobile_verified_at IS NOT NULL AND m.mobile=u.mobile AND m.user_id IS NULL`, [uid]);
    const rows = await this.db.q(`SELECT b.*, m.role, r.name AS role_name, r.permissions FROM khata.businesses b JOIN khata.members m ON m.business_id=b.id LEFT JOIN khata.roles r ON r.id=m.role_id
      WHERE m.user_id=$1 AND b.deleted_at IS NULL ORDER BY b.created_at`, [uid]);
    return rows.map((b) => ({ ...b, permissions: allowed(b.role, b.permissions) }));
  }
  /** Makes this person the owner of the shop that `make` adds. */
  async openShop(u: AuthUser, m: EntityManager, make: (ownerId: string, mobile: string) => Promise<Row>): Promise<Row> {
    const user = await this.db.one(`SELECT mobile, full_name FROM identity.users WHERE id=$1 FOR UPDATE`, [u.id], m);
    if (!user?.mobile) throw new BadRequestException('Add a mobile number to your account first');
    const owned = await this.db.one(`SELECT count(*) AS shop_count FROM khata.businesses WHERE owner_id=$1 AND deleted_at IS NULL`, [u.id], m);
    if (owned!.shopCount >= 20) throw new BadRequestException('You can own up to 20 shops');
    const b = await make(u.id, user.mobile);
    await this.db.insert('khata.members', { businessId: b.id, userId: u.id, mobile: user.mobile, name: user.fullName ?? 'Owner', role: 'OWNER' }, m);
    return { ...b, role: 'OWNER', permissions: allowed('OWNER') };
  }
  createShop(u: AuthUser, d: BusinessDto) {
    return this.db.tx((m) => this.openShop(u, m, (ownerId, phone) => this.db.insert('khata.businesses', { phone, ...d, stateCode: d.stateCode ?? d.gstin?.slice(0, 2), ownerId }, m)));
  }
  async patchShop(c: Ctx, d: BusinessPatch) {
    const keys = Object.entries(d).filter(([, v]) => v !== undefined);
    if (d.logoFileId) await this.requireFile(c, d.logoFileId);
    if (!c.can.includes('approve') && keys.some(([k]) => k.startsWith('approve'))) throw new ForbiddenException('Only someone who can approve may change these limits');
    if (keys.length) {
      const snake = (s: string) => s.replace(/([A-Z])/g, '_$1').toLowerCase();
      await this.db.q(`UPDATE khata.businesses SET ${keys.map(([k], i) => `${snake(k)}=$${i + 2}`).join(',')}, updated_at=now() WHERE id=$1`, [c.bid, ...keys.map(([, v]) => v)]);
      await this.log(c, 'shop.update', 'Updated shop details');
    }
    return { ...(await this.db.one(`SELECT * FROM khata.businesses WHERE id=$1`, [c.bid])), role: c.role, permissions: c.can };
  }
  async deleteShop(c: Ctx) {
    await this.db.q(`UPDATE khata.businesses SET deleted_at=now() WHERE id=$1`, [c.bid]);
    await this.log(c, 'shop.delete', 'Deleted the shop');
  }

  // ── Team ──
  team(c: Ctx) {
    return this.db.q(`SELECT m.id, m.name, m.mobile, m.role, m.role_id, r.name AS role_name, m.created_at, (m.user_id IS NOT NULL) AS joined FROM khata.members m LEFT JOIN khata.roles r ON r.id=m.role_id WHERE m.business_id=$1 ORDER BY m.created_at`, [c.bid]);
  }
  roles(c: Ctx) {
    return this.db.q(`SELECT r.id, r.name, r.permissions, (SELECT count(*) FROM khata.members m WHERE m.role_id=r.id) AS member_count FROM khata.roles r WHERE r.business_id=$1 ORDER BY lower(r.name)`, [c.bid])
      .then((roles) => ({ roles, permissions: Object.entries(PERMISSIONS).map(([key, label]) => ({ key, label })) }));
  }
  async saveRole(c: Ctx, d: RoleDto, id?: string) {
    try {
      const r = id ? await this.db.update('khata.roles', c.bid, id, d) : await this.db.insert('khata.roles', { ...d, businessId: c.bid });
      if (!r) throw new NotFoundException('Role not found');
      await this.log(c, 'role.save', `Saved role ${d.name}`);
      return this.roles(c);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('There is already a role with this name');
      throw e;
    }
  }
  async removeRole(c: Ctx, id: string) {
    const r = await this.db.one(`DELETE FROM khata.roles WHERE business_id=$1 AND id=$2 AND NOT EXISTS (SELECT 1 FROM khata.members WHERE role_id=$2) RETURNING name`, [c.bid, id]);
    if (!r) throw new BadRequestException('Give the people with this role another role first');
    await this.log(c, 'role.remove', `Removed role ${r.name}`);
  }
  private async requireRole(c: Ctx, id: string) {
    if (!(await this.db.one(`SELECT 1 AS ok FROM khata.roles WHERE business_id=$1 AND id=$2`, [c.bid, id]))) throw new BadRequestException('Choose a role');
  }
  async addMember(c: Ctx, d: MemberDto) {
    if (d.roleId) await this.requireRole(c, d.roleId);
    await this.plans.requireTeamRoom(c.bid);
    try {
      // user_id is linked only for a number whose owner has already proven it by code.
      const u = await this.db.one(`SELECT id FROM identity.users WHERE mobile=$1 AND mobile_verified_at IS NOT NULL`, [d.mobile]);
      const m = await this.db.insert('khata.members', { businessId: c.bid, userId: u?.id, ...d });
      await this.log(c, 'team.add', `Added ${d.name} as ${d.role.toLowerCase()}`);
      return { id: m.id, name: m.name, mobile: m.mobile, role: m.role, roleId: m.roleId, joined: !!m.userId };
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This number is already in the team');
      throw e;
    }
  }
  async patchMember(c: Ctx, id: string, d: MemberPatch) {
    if (d.roleId) await this.requireRole(c, d.roleId);
    const m = await this.db.one(`UPDATE khata.members SET name=COALESCE($3,name), role=COALESCE($4,role), role_id=CASE WHEN $5 THEN $6::uuid ELSE role_id END WHERE business_id=$1 AND id=$2 AND role<>'OWNER' RETURNING id,name,mobile,role,role_id`, [c.bid, id, d.name ?? null, d.role ?? null, d.roleId !== undefined, d.roleId ?? null]);
    if (!m) throw new NotFoundException('Team member not found');
    await this.log(c, 'team.update', `Changed ${m.name} (${m.role.toLowerCase()})`);
    return m;
  }
  async removeMember(c: Ctx, id: string) {
    const m = await this.db.one(`DELETE FROM khata.members WHERE business_id=$1 AND id=$2 AND role<>'OWNER' RETURNING name`, [c.bid, id]);
    if (!m) throw new NotFoundException('Team member not found');
    await this.log(c, 'team.remove', `Removed ${m.name} from the team`);
  }
  activity(c: Ctx, q: PageQuery) {
    return this.db.q(`SELECT a.id, a.action, a.summary, a.created_at, COALESCE(m.name, u.full_name, u.mobile) AS by_name
      FROM khata.activity a LEFT JOIN khata.members m ON m.business_id=a.business_id AND m.user_id=a.user_id
      LEFT JOIN identity.users u ON u.id=a.user_id WHERE a.business_id=$1 ORDER BY a.id DESC LIMIT ${PAGE} OFFSET $2`, [c.bid, q.offset ?? 0]);
  }

  // ── Parties ──
  async parties(c: Ctx, q: PartyQuery) {
    const live = `p.business_id=$1 AND p.archived_at IS ${q.filter === 'archived' ? 'NOT ' : ''}NULL AND ($2::text IS NULL OR p.type=$2)`;
    const filter = { all: '', archived: '', get: 'AND p.balance_paise>0', give: 'AND p.balance_paise<0', settled: 'AND p.balance_paise=0', due: `AND p.balance_paise>0 AND ${DUE_ON}<=$6`,
      quiet: `AND COALESCE(p.last_entry_at, p.created_at) < now() - interval '30 days'` }[q.filter ?? 'all'];
    const digits = q.q?.replace(/\D/g, '');
    const where = `AND ($3::text IS NULL OR p.name ILIKE $3 OR ($4<>'' AND p.mobile LIKE '%'||$4||'%')) AND ($5::text IS NULL OR $5=ANY(p.tags)) AND $6::date IS NOT NULL ${filter}`;
    const last = 'COALESCE(p.last_entry_at, p.created_at)';
    const order = { recent: `${last} DESC`, oldest: last, name: 'lower(p.name)', highest: 'abs(p.balance_paise) DESC' }[q.sort ?? 'recent'];
    const args = [c.bid, q.type ?? null, like(q.q), digits ?? '', q.tag ?? null, todayIST()];
    const [sum, count, rows] = await Promise.all([
      this.db.one(`SELECT COALESCE(sum(greatest(balance_paise,0)),0)::bigint AS get_paise, COALESCE(sum(greatest(-balance_paise,0)),0)::bigint AS give_paise FROM khata.parties p WHERE ${live}`, args.slice(0, 2)),
      this.db.one(`SELECT count(*) AS row_count FROM khata.parties p WHERE ${live} ${where}`, args),
      this.db.q(`${PARTY_SELECT} AND ${live} ${where} ORDER BY ${order}, p.id LIMIT $7 OFFSET $8`, [...args, q.limit ?? 2000, q.offset ?? 0]),
    ]);
    return { getPaise: sum!.getPaise, givePaise: sum!.givePaise, count: count!.rowCount, rows };
  }
  async party(c: Ctx, id: string, m?: EntityManager) {
    const p = await this.db.one(`${PARTY_SELECT} AND p.id=$2`, [c.bid, id], m);
    if (!p) throw new NotFoundException('Customer or supplier not found');
    return p;
  }
  async insertParty(c: Ctx, d: NewPartyDto, m: EntityManager) {
    const { openingPaise, ...data } = d;
    const p = await this.db.insert('khata.parties', { ...data, stateCode: data.stateCode ?? data.gstin?.slice(0, 2), businessId: c.bid }, m);
    if (openingPaise) {
      await this.db.insert('khata.ledger_entries', {
        businessId: c.bid, partyId: p.id, kind: openingPaise > 0 ? 'GAVE' : 'GOT', amountPaise: Math.abs(openingPaise),
        entryDate: todayIST(), note: 'Opening balance', source: 'OPENING', createdBy: c.uid,
      }, m);
    }
    return p;
  }
  async createParty(c: Ctx, d: NewPartyDto) {
    try {
      const p = await this.db.tx(async (m) => {
        const row = await this.insertParty(c, d, m);
        await this.log(c, 'party.create', `Added ${d.type.toLowerCase()} ${d.name}`, m);
        return row;
      });
      return this.party(c, p.id);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException(`Another ${d.type.toLowerCase()} already has this mobile number`);
      throw e;
    }
  }
  /** Each row stands alone: a duplicate number skips that row and is reported, the rest are saved. */
  async importParties(c: Ctx, rows: NewPartyDto[]) {
    const skipped: { row: number; name: string; reason: string }[] = [];
    for (const [i, d] of rows.entries()) {
      try { await this.db.tx((m) => this.insertParty(c, d, m)); }
      catch (e) {
        if (!isUnique(e)) throw e;
        skipped.push({ row: i + 1, name: d.name, reason: 'Mobile number already exists' });
      }
    }
    const added = rows.length - skipped.length;
    await this.log(c, 'party.import', `Imported ${added} contacts`);
    return { added, skipped };
  }
  async patchParty(c: Ctx, id: string, d: PartyPatch) {
    try {
      const p = await this.db.update('khata.parties', c.bid, id, d);
      if (!p) throw new NotFoundException('Customer or supplier not found');
      await this.log(c, 'party.update', `Updated ${p.name}`);
      return this.party(c, id);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('Another contact already has this mobile number');
      throw e;
    }
  }
  async archiveParty(c: Ctx, id: string, archived: boolean) {
    try {
      const p = await this.db.one(`UPDATE khata.parties SET archived_at=${archived ? 'now()' : 'NULL'}, updated_at=now() WHERE business_id=$1 AND id=$2 RETURNING name`, [c.bid, id]);
      if (!p) throw new NotFoundException('Customer or supplier not found');
      await this.log(c, archived ? 'party.archive' : 'party.restore', `${archived ? 'Archived' : 'Restored'} ${p.name}`);
      return this.party(c, id);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('An active contact already uses this mobile number');
      throw e;
    }
  }
  private pinHash(partyId: string, pin: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('OTP_SECRET')).update(`pin:${partyId}:${pin}`).digest('hex');
  }
  /** When the customer's link stops working, and the PIN they must type. */
  async shareRules(c: Ctx, id: string, d: ShareDto) {
    const p = await this.party(c, id);
    if (d.expiresOn && d.expiresOn < todayIST()) throw new BadRequestException('Choose a day from today');
    await this.db.update('khata.parties', c.bid, id, { shareExpiresOn: d.expiresOn, sharePinHash: d.pin === undefined ? undefined : d.pin && this.pinHash(id, d.pin), sharePinTries: 0 });
    await this.log(c, 'party.link', `Changed the statement link of ${p.name}`);
    return this.party(c, id);
  }
  async resetShare(c: Ctx, id: string) {
    const p = await this.db.one(`UPDATE khata.parties SET share_token=encode(gen_random_bytes(18),'hex'), share_pin_tries=0 WHERE business_id=$1 AND id=$2 RETURNING share_token`, [c.bid, id]);
    if (!p) throw new NotFoundException('Customer or supplier not found');
    return p;
  }

  // ── Ledger ──
  /** Newest first, each with the balance right after it. */
  entries(c: Ctx, partyId: string, q: PageQuery = {}, limit: number | null = PAGE) {
    return this.db.q(`SELECT * FROM (
        SELECT e.id, e.kind, e.amount_paise, e.entry_date, e.note, e.mode, e.source, e.bill_id, e.file_id, e.replaces_id, e.created_at,
          m.name AS by_name, sum(${SIGNED}) OVER (ORDER BY e.entry_date, e.created_at, e.id)::bigint AS balance_paise
        FROM khata.ledger_entries e LEFT JOIN khata.members m ON m.business_id=e.business_id AND m.user_id=e.created_by
        WHERE e.business_id=$1 AND e.party_id=$2 AND e.voided_at IS NULL) x
      WHERE ($3::date IS NULL OR entry_date>=$3) AND ($4::date IS NULL OR entry_date<=$4)
      ORDER BY entry_date DESC, created_at DESC, id DESC LIMIT $5 OFFSET $6`, [c.bid, partyId, q.from ?? null, q.to ?? null, limit, q.offset ?? 0]);
  }

  private async writeEntry(c: Ctx, party: Row, d: EntryDto, m: EntityManager, replacesId?: string): Promise<Row & { cashId?: string }> {
    if (d.fileId) await this.requireFile(c, d.fileId, m);
    const e = await this.db.insert('khata.ledger_entries', { ...d, businessId: c.bid, partyId: party.id, replacesId, createdBy: c.uid }, m);
    if (d.mode) {
      const cash = await this.db.insert('khata.cash_entries', {
        businessId: c.bid, direction: d.kind === 'GOT' ? 'IN' : 'OUT', mode: d.mode, amountPaise: d.amountPaise, entryDate: d.entryDate,
        category: party.type === 'CUSTOMER' ? 'Customer payment' : 'Supplier payment', note: party.name, source: 'LEDGER', ledgerEntryId: e.id, createdBy: c.uid,
      }, m);
      return { ...e, cashId: cash.id };
    }
    return e;
  }

  /** Writes an entry as part of something larger. `cashId` is its cashbook entry, if money changed hands. */
  async entryIn(c: Ctx, partyId: string, d: EntryDto, m: EntityManager): Promise<Row & { cashId?: string }> {
    const party = await this.party(c, partyId, m);
    if (party.archivedAt) throw new BadRequestException('Restore this contact before adding entries');
    const e = await this.writeEntry(c, party, d, m);
    await this.log(c, 'entry.create', `${d.kind === 'GAVE' ? 'Gave' : 'Got'} ${rupees(d.amountPaise)}: ${party.name}`, m);
    return e;
  }
  async addEntry(c: Ctx, partyId: string, d: EntryDto) {
    try {
      return await this.db.tx(async (m) => {
        const { cashId, ...e } = await this.entryIn(c, partyId, d, m);
        return { ...e, partyBalancePaise: (await this.party(c, partyId, m)).balancePaise };
      });
    } catch (e) {
      // The same tap sent twice (slow network, retry): answer with the entry already saved.
      const saved = d.clientId && isUnique(e) ? await this.db.one(`SELECT * FROM khata.ledger_entries WHERE business_id=$1 AND client_id=$2 AND party_id=$3`, [c.bid, d.clientId, partyId]) : undefined;
      if (saved) return { ...saved, partyBalancePaise: (await this.party(c, partyId)).balancePaise };
      throw e;
    }
  }

  /** What this entry was before each change, newest first. */
  async history(c: Ctx, id: string) {
    const rows = await this.db.q(`WITH RECURSIVE h AS (SELECT e.*, 0 AS step FROM khata.ledger_entries e WHERE e.business_id=$1 AND e.id=$2
        UNION ALL SELECT e.*, h.step+1 FROM khata.ledger_entries e JOIN h ON e.id=h.replaces_id AND e.business_id=$1 WHERE h.step<100)
      SELECT h.id, h.kind, h.amount_paise, h.entry_date, h.note, h.mode, h.created_at, COALESCE(m.name, u.full_name, u.mobile) AS by_name FROM h LEFT JOIN khata.members m ON m.business_id=$1 AND m.user_id=h.created_by LEFT JOIN identity.users u ON u.id=h.created_by ORDER BY h.step`, [c.bid, id]);
    if (!rows.length) throw new NotFoundException('Entry not found');
    return rows;
  }

  private async voidRow(c: Ctx, id: string, m: EntityManager) {
    const e = await this.db.one(`SELECT * FROM khata.ledger_entries WHERE business_id=$1 AND id=$2 AND voided_at IS NULL FOR UPDATE`, [c.bid, id], m);
    if (!e) throw new NotFoundException('Entry not found');
    if (e.billId) throw new BadRequestException('This entry comes from a bill. Cancel the bill to remove it.');
    await this.db.q(`UPDATE khata.ledger_entries SET voided_at=now(), voided_by=$2 WHERE id=$1`, [id, c.uid], m);
    await this.db.q(`UPDATE khata.cash_entries SET voided_at=now(), voided_by=$2 WHERE ledger_entry_id=$1 AND voided_at IS NULL`, [id, c.uid], m);
    if (e.source === 'LOYALTY') await this.db.q(`UPDATE khata.loyalty_entries SET voided_at=now() WHERE ledger_entry_id=$1 AND voided_at IS NULL`, [id], m);
    return e;
  }
  editEntry(c: Ctx, id: string, d: EntryDto) {
    return this.db.tx(async (m) => {
      const old = await this.voidRow(c, id, m);
      if (old.source === 'LOYALTY') throw new BadRequestException('Points cannot be edited. Delete this entry and use the points again.');
      const party = await this.party(c, old.partyId, m);
      const { cashId, ...e } = await this.writeEntry(c, party, { ...d, clientId: undefined }, m, id);
      await this.db.q(`UPDATE khata.planned_payments SET cash_entry_id=$3, paid_at=CASE WHEN $3::uuid IS NULL THEN NULL ELSE paid_at END WHERE business_id=$1 AND cash_entry_id IN (SELECT id FROM khata.cash_entries WHERE ledger_entry_id=$2)`, [c.bid, id, cashId ?? null], m);
      await this.log(c, 'entry.edit', `Changed entry of ${party.name}: ${rupees(old.amountPaise)} to ${rupees(d.amountPaise)}`, m);
      return e;
    });
  }
  voidEntry(c: Ctx, id: string) {
    return this.db.tx(async (m) => {
      const e = await this.voidRow(c, id, m);
      // A planned payment that this entry had settled is waiting again.
      await this.db.q(`UPDATE khata.planned_payments SET paid_at=NULL, cash_entry_id=NULL, updated_at=now() WHERE business_id=$1 AND cash_entry_id IN (SELECT id FROM khata.cash_entries WHERE ledger_entry_id=$2)`, [c.bid, id], m);
      const party = await this.party(c, e.partyId, m);
      await this.log(c, 'entry.delete', `Deleted ${e.kind === 'GAVE' ? 'gave' : 'got'} ${rupees(e.amountPaise)}: ${party.name}`, m);
    });
  }

  // ── Reminders ──
  /** Prepares the message and a WhatsApp/SMS link. The shopkeeper sends it from their own phone, which costs nothing. */
  async remind(c: Ctx, d: RemindDto) {
    const shop = (await this.db.one(`SELECT * FROM khata.businesses WHERE id=$1`, [c.bid]))!;
    const parties = await this.db.q(`${PARTY_SELECT} AND p.id=ANY($2) AND p.archived_at IS NULL AND p.balance_paise>0 ORDER BY lower(p.name)`, [c.bid, d.partyIds]);
    if (!parties.length) throw new BadRequestException('Nothing is due from the selected contacts');
    const out = [];
    for (const p of parties) {
      await this.db.insert('khata.reminders', { businessId: c.bid, partyId: p.id, channel: d.channel, balancePaise: p.balancePaise, createdBy: c.uid });
      out.push({ partyId: p.id, name: p.name, ...this.reminder(shop, p, d.channel) });
    }
    return out;
  }
  reminder(shop: Row, p: Row, channel: string) {
    const message = `Hello ${p.name}, your balance of ${rupees(p.balancePaise)} at ${shop.name} is due. See the details${shop.upiId ? ' and pay by UPI' : ''} here: ${webUrl()}/s?t=${p.shareToken}`;
    const to = p.mobile?.slice(1);
    const text = encodeURIComponent(message);
    return { message, url: channel === 'SHARE' || !to ? null : channel === 'WHATSAPP' ? `https://wa.me/${to}?text=${text}` : `sms:+${to}?body=${text}` };
  }

  /** What the customer sees from the link in a reminder. No login, so only what they need. */
  async publicStatement(token: string, pin?: string) {
    const p = await this.openLink(token, pin);
    return shopScope.run(p.businessId, () => this.readStatement(p));
  }
  /** Checks the link, its last day and its PIN. After ten wrong PINs the shop has to make a new link. */
  async openLink(token: string, pin?: string): Promise<Row> {
    if (!/^[0-9a-f]{36}$/.test(token)) throw new NotFoundException('This link is not valid');
    const p = await this.db.one(`SELECT p.id, p.business_id, p.name, p.share_expires_on, p.share_pin_hash, p.share_pin_tries, b.name AS shop_name, b.phone AS shop_phone, b.address AS shop_address, b.upi_id
      FROM khata.parties p JOIN khata.businesses b ON b.id=p.business_id WHERE p.share_token=$1 AND p.archived_at IS NULL AND b.deleted_at IS NULL`, [token]);
    if (!p) throw new NotFoundException('This link is not valid');
    if (p.shareExpiresOn && p.shareExpiresOn < todayIST()) throw new NotFoundException('This link has expired. Ask the shop for a new one.');
    if (p.sharePinHash) {
      if (p.sharePinTries >= 10) throw new ForbiddenException('Too many wrong PINs. Ask the shop for a new link.');
      if (!pin) throw new ForbiddenException('PIN needed');
      // The try is counted before it is compared, so guesses sent all at once cannot get past ten.
      if (!(await this.db.one(`UPDATE khata.parties SET share_pin_tries=share_pin_tries+1 WHERE id=$1 AND share_pin_tries<10 RETURNING id`, [p.id]))) throw new ForbiddenException('Too many wrong PINs. Ask the shop for a new link.');
      if (this.pinHash(p.id, pin) !== p.sharePinHash) throw new ForbiddenException('That PIN is not right');
      await this.db.q(`UPDATE khata.parties SET share_pin_tries=0 WHERE id=$1`, [p.id]);
    }
    return p;
  }
  private async readStatement(p: Row) {
    const c = { bid: p.businessId } as Ctx;
    const entries = (await this.entries(c, p.id, {}, 100)).map((e) => ({ id: e.id, kind: e.kind, amountPaise: e.amountPaise, entryDate: e.entryDate, note: e.note, balancePaise: e.balancePaise }));
    const { balancePaise, type } = await this.party(c, p.id);
    const upiUrl = p.upiId && balancePaise > 0 ? `upi://pay?${new URLSearchParams({ pa: p.upiId, pn: p.shopName, am: (balancePaise / 100).toFixed(2), cu: 'INR', tn: `Payment to ${p.shopName}`.slice(0, 50) }).toString().replace(/\+/g, '%20')}` : null;
    return { name: p.name, shopName: p.shopName, shopPhone: p.shopPhone, shopAddress: p.shopAddress, balancePaise, upiUrl, entries,
      canRate: type === 'CUSTOMER' && entries.length > 0, rating: (await this.db.one(`SELECT stars, text, reply FROM khata.ratings WHERE party_id=$1`, [p.id])) ?? null };
  }

  // ── Cashbook ──
  async cash(c: Ctx, q: CashQuery): Promise<Row> {
    const range = [c.bid, q.from ?? null, q.to ?? null];
    const where = `business_id=$1 AND voided_at IS NULL AND ($2::date IS NULL OR entry_date>=$2) AND ($3::date IS NULL OR entry_date<=$3)${q.kind === 'expense' ? ` AND ${IS_EXPENSE}` : ''}`;
    const sum = (dir: string, mode: string) => `COALESCE(sum(amount_paise) FILTER (WHERE direction='${dir}' AND mode='${mode}'),0)::bigint`;
    const [rows, period, all] = await Promise.all([
      this.db.q(`SELECT * FROM khata.cash_entries WHERE ${where} ORDER BY entry_date DESC, created_at DESC, id LIMIT ${PAGE} OFFSET $4`, [...range, q.offset ?? 0]),
      this.db.one(`SELECT ${sum('IN', 'CASH')} AS cash_in_paise, ${sum('OUT', 'CASH')} AS cash_out_paise, ${sum('IN', 'ONLINE')} AS online_in_paise, ${sum('OUT', 'ONLINE')} AS online_out_paise FROM khata.cash_entries WHERE ${where}`, range),
      this.db.one(`SELECT (${sum('IN', 'CASH')}-${sum('OUT', 'CASH')}) AS cash_in_hand_paise, (${sum('IN', 'ONLINE')}-${sum('OUT', 'ONLINE')}) AS online_balance_paise FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL`, [c.bid]),
    ]);
    return { ...period, ...all, rows };
  }
  async addCash(c: Ctx, d: CashDto) {
    if (d.fileId) await this.requireFile(c, d.fileId);
    try {
      const e = await this.db.insert('khata.cash_entries', { ...d, businessId: c.bid, createdBy: c.uid });
      await this.log(c, 'cash.create', `Cashbook ${d.direction.toLowerCase()} ${rupees(d.amountPaise)}${d.category ? `: ${d.category}` : ''}`);
      return e;
    } catch (e) {
      const saved = d.clientId && isUnique(e) ? await this.db.one(`SELECT * FROM khata.cash_entries WHERE business_id=$1 AND client_id=$2`, [c.bid, d.clientId]) : undefined;
      if (saved) return saved;
      throw e;
    }
  }
  private async voidCashRow(c: Ctx, id: string, m: EntityManager) {
    const row = await this.db.one(`SELECT * FROM khata.cash_entries WHERE business_id=$1 AND id=$2 AND voided_at IS NULL FOR UPDATE`, [c.bid, id], m);
    if (!row) throw new NotFoundException('Entry not found');
    if (row.source === 'CLOSING') throw new BadRequestException('Open that day again in Daily closing instead');
    if (row.source !== 'MANUAL') throw new BadRequestException('Change the original khata entry, bill or salary payment instead');
    await this.db.q(`UPDATE khata.cash_entries SET voided_at=now(), voided_by=$2 WHERE id=$1`, [id, c.uid], m);
    return row;
  }
  async editCash(c: Ctx, id: string, d: CashDto) {
    if (d.fileId) await this.requireFile(c, d.fileId);
    return this.db.tx(async (m) => {
      const old = await this.voidCashRow(c, id, m);
      const e = await this.db.insert('khata.cash_entries', { ...d, clientId: undefined, replacesId: id, businessId: c.bid, createdBy: c.uid }, m);
      await this.log(c, 'cash.edit', `Changed cashbook ${d.direction.toLowerCase()} ${rupees(old.amountPaise)} to ${rupees(d.amountPaise)}${d.category ? `: ${d.category}` : ''}`, m);
      return e;
    });
  }
  async voidCash(c: Ctx, id: string) {
    const row = await this.db.tx((m) => this.voidCashRow(c, id, m));
    await this.log(c, 'cash.delete', `Deleted cashbook ${row.direction.toLowerCase()} ${rupees(row.amountPaise)}`);
  }

  // ── Closing the day ──
  /** Cash for one day from the cashbook, beside what was counted if the day is closed. */
  async closing(c: Ctx, day: string, m?: EntityManager): Promise<Row> {
    const sum = (f: string) => `COALESCE(sum(amount_paise) FILTER (WHERE ${f}),0)::bigint`;
    const cash = (await this.db.one(`SELECT ${sum(`mode='CASH' AND entry_date<$2 AND direction='IN'`)}-${sum(`mode='CASH' AND entry_date<$2 AND direction='OUT'`)} AS opening_paise,
        ${sum(`mode='CASH' AND entry_date=$2 AND direction='IN'`)} AS cash_in_paise, ${sum(`mode='CASH' AND entry_date=$2 AND direction='OUT'`)} AS cash_out_paise,
        ${sum(`mode='ONLINE' AND entry_date=$2 AND direction='IN'`)} AS online_in_paise, ${sum(`mode='ONLINE' AND entry_date=$2 AND direction='OUT'`)} AS online_out_paise
      FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND entry_date<=$2`, [c.bid, day], m))!;
    const row = await this.db.one(`SELECT d.id, d.expected_paise, d.counted_paise, d.note, d.created_at, d.cash_entry_id IS NOT NULL AS adjusted, m.name AS by_name FROM khata.daily_closings d LEFT JOIN khata.members m ON m.business_id=d.business_id AND m.user_id=d.closed_by
      WHERE d.business_id=$1 AND d.day_date=$2 AND d.voided_at IS NULL`, [c.bid, day], m);
    const expectedPaise = cash.openingPaise + cash.cashInPaise - cash.cashOutPaise;
    // Entries added or changed for a day after it was closed do not alter the closing. They are pointed out.
    return { dayDate: day, ...cash, expectedPaise, closed: row ? { ...row, changedPaise: expectedPaise - (row.adjusted ? row.countedPaise : row.expectedPaise) } : null };
  }
  closings(c: Ctx) {
    return this.db.q(`SELECT day_date, expected_paise, counted_paise, note, cash_entry_id IS NOT NULL AS adjusted FROM khata.daily_closings WHERE business_id=$1 AND voided_at IS NULL ORDER BY day_date DESC LIMIT 60`, [c.bid]);
  }
  async closeDay(c: Ctx, d: ClosingDto) {
    if (d.dayDate > todayIST()) throw new BadRequestException('That day has not come yet');
    try {
      await this.db.tx(async (m) => {
        const now = await this.closing(c, d.dayDate, m);
        const diff = d.countedPaise - now.expectedPaise;
        const entry = d.adjust && diff ? await this.db.insert('khata.cash_entries', { businessId: c.bid, direction: diff > 0 ? 'IN' : 'OUT', mode: 'CASH', amountPaise: Math.abs(diff), entryDate: d.dayDate, category: diff > 0 ? 'Extra cash' : 'Cash short', note: 'Daily closing', source: 'CLOSING', createdBy: c.uid }, m) : null;
        await this.db.insert('khata.daily_closings', { businessId: c.bid, dayDate: d.dayDate, openingPaise: now.openingPaise, cashInPaise: now.cashInPaise, cashOutPaise: now.cashOutPaise, expectedPaise: now.expectedPaise, countedPaise: d.countedPaise, cashEntryId: entry?.id, note: d.note, closedBy: c.uid }, m);
        await this.log(c, 'day.close', `Closed ${niceDay(d.dayDate)}: counted ${rupees(d.countedPaise)}${diff ? `, ${rupees(Math.abs(diff))} ${diff > 0 ? 'extra' : 'short'}` : ''}`, m);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This day is already closed');
      throw e;
    }
    return this.closing(c, d.dayDate);
  }
  async openDay(c: Ctx, day: string) {
    await this.db.tx(async (m) => {
      const r = await this.db.one(`UPDATE khata.daily_closings SET voided_at=now() WHERE business_id=$1 AND day_date=$2 AND voided_at IS NULL RETURNING cash_entry_id`, [c.bid, day], m);
      if (!r) throw new NotFoundException('This day is not closed');
      if (r.cashEntryId) await this.db.q(`UPDATE khata.cash_entries SET voided_at=now(), voided_by=$2 WHERE id=$1 AND voided_at IS NULL`, [r.cashEntryId, c.uid], m);
      await this.log(c, 'day.open', `Opened ${niceDay(day)} again`, m);
    });
    return this.closing(c, day);
  }

  // ── Photos ──
  async saveFile(c: Ctx, f?: { buffer: Buffer; size: number }) {
    const b = f?.buffer;
    // Trust the bytes, not the name or type the browser sent.
    const mime = !b ? null : b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'image/jpeg'
      : b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'image/png'
      : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp'
      : b.subarray(0, 5).toString() === '%PDF-' ? 'application/pdf' : null;
    if (!f || !mime) throw new BadRequestException('Attach a JPG, PNG, WebP or PDF file');
    // Storage costs money every month, so one shop cannot fill it up.
    const room = Number(this.config.get('KHATA_SHOP_FILES_MB') ?? 500);
    const used = await this.db.one(`SELECT COALESCE(sum(size),0)::bigint AS used_count FROM khata.files WHERE business_id=$1`, [c.bid]);
    if (used!.usedCount + f.size > room * 1024 * 1024) throw new BadRequestException(`This shop has used its ${room} MB for photos and files. Write to us under Help to get more.`);
    return this.keepFile(c.bid, c.uid, mime, b!);
  }
  async keepFile(bid: string, uid: string, mime: string, data: Buffer) {
    const r = await this.db.insert('khata.files', { businessId: bid, mime, size: data.length, ...(await this.storage.put(bid, mime, data)), createdBy: uid });
    return { id: r.id as string, mime, size: data.length };
  }
  async file(c: Pick<Ctx, 'bid'>, id: string) {
    const f = await this.db.one(`SELECT mime, data, storage_key FROM khata.files WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!f) throw new NotFoundException('File not found');
    return { mime: f.mime as string, data: await this.storage.get(f) };
  }
  async requireFile(c: Ctx, id: string, m?: EntityManager) {
    if (!(await this.db.one(`SELECT 1 AS ok FROM khata.files WHERE business_id=$1 AND id=$2`, [c.bid, id], m))) throw new BadRequestException('Attachment not found');
  }

}
