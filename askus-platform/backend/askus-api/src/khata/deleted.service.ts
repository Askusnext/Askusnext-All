import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row } from './common/db';
import { rupees } from './common/util';
import { Ctx } from './access';
import { CoreService, PAGE, like } from './core.service';
import { PageQuery } from './dto';
import { billMessage, entryMessage } from './messages';

/** Entries that were deleted, and bringing them back. An entry that was only changed is not here: its new version replaced it. */
@Injectable()
export class DeletedService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  async entries(c: Ctx, q: PageQuery & { q?: string }) {
    return this.db.q(`SELECT e.id, e.kind, e.amount_paise, e.entry_date, e.note, e.mode, e.voided_at, e.party_id, p.name AS party_name, p.type AS party_type, p.archived_at IS NOT NULL AS archived, COALESCE(m.name, u.full_name, u.mobile) AS by_name
      FROM khata.ledger_entries e JOIN khata.parties p ON p.id=e.party_id LEFT JOIN khata.members m ON m.business_id=e.business_id AND m.user_id=e.voided_by LEFT JOIN identity.users u ON u.id=e.voided_by
      WHERE e.business_id=$1 AND e.voided_at IS NOT NULL AND e.bill_id IS NULL AND e.source IN ('MANUAL','OPENING') AND NOT EXISTS (SELECT 1 FROM khata.ledger_entries n WHERE n.replaces_id=e.id)
        AND ($2::text IS NULL OR p.name ILIKE $2 OR e.note ILIKE $2) ORDER BY e.voided_at DESC, e.id LIMIT ${PAGE} OFFSET $3`, [c.bid, like(q.q), q.offset ?? 0]);
  }
  async cash(c: Ctx, q: PageQuery & { q?: string }) {
    return this.db.q(`SELECT e.id, e.direction, e.amount_paise, e.entry_date, e.category, e.note, e.mode, e.voided_at, COALESCE(m.name, u.full_name, u.mobile) AS by_name
      FROM khata.cash_entries e LEFT JOIN khata.members m ON m.business_id=e.business_id AND m.user_id=e.voided_by LEFT JOIN identity.users u ON u.id=e.voided_by
      WHERE e.business_id=$1 AND e.voided_at IS NOT NULL AND e.source='MANUAL' AND NOT EXISTS (SELECT 1 FROM khata.cash_entries n WHERE n.replaces_id=e.id)
        AND ($2::text IS NULL OR e.category ILIKE $2 OR e.note ILIKE $2) ORDER BY e.voided_at DESC, e.id LIMIT ${PAGE} OFFSET $3`, [c.bid, like(q.q), q.offset ?? 0]);
  }

  /** The old row stays deleted, as history. A new one takes its place, so balances only ever add up in one way. */
  restoreEntry(c: Ctx, id: string) {
    return this.db.tx(async (m) => {
      const e = await this.db.one(`SELECT * FROM khata.ledger_entries WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
      if (!e || !e.voidedAt || e.billId || !['MANUAL', 'OPENING'].includes(e.source)) throw new NotFoundException('This deleted entry was not found');
      if (await this.db.one(`SELECT 1 AS yes FROM khata.ledger_entries WHERE replaces_id=$1 LIMIT 1`, [id], m)) throw new ConflictException('This entry is already back');
      const party = await this.core.party(c, e.partyId, m);
      if (party.archivedAt) throw new BadRequestException(`${party.name} is archived. Restore the contact first.`);
      const back = await this.db.insert('khata.ledger_entries', { businessId: c.bid, partyId: e.partyId, kind: e.kind, amountPaise: e.amountPaise, entryDate: e.entryDate, note: e.note, mode: e.mode, source: e.source, fileId: e.fileId, replacesId: id, createdBy: c.uid }, m);
      if (e.mode) await this.db.insert('khata.cash_entries', { businessId: c.bid, direction: e.kind === 'GOT' ? 'IN' : 'OUT', mode: e.mode, amountPaise: e.amountPaise, entryDate: e.entryDate, category: party.type === 'CUSTOMER' ? 'Customer payment' : 'Supplier payment', note: party.name, source: 'LEDGER', ledgerEntryId: back.id, createdBy: c.uid }, m);
      await this.core.log(c, 'entry.restore', `Brought back ${e.kind === 'GAVE' ? 'gave' : 'got'} ${rupees(e.amountPaise)}: ${party.name}`, m);
      return { id: back.id, partyId: party.id, partyBalancePaise: (await this.core.party(c, party.id, m)).balancePaise };
    });
  }
  restoreCash(c: Ctx, id: string) {
    return this.db.tx(async (m) => {
      const e = await this.db.one(`SELECT * FROM khata.cash_entries WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
      if (!e || !e.voidedAt || e.source !== 'MANUAL') throw new NotFoundException('This deleted entry was not found');
      if (await this.db.one(`SELECT 1 AS yes FROM khata.cash_entries WHERE replaces_id=$1 LIMIT 1`, [id], m)) throw new ConflictException('This entry is already back');
      const back = await this.db.insert('khata.cash_entries', { businessId: c.bid, direction: e.direction, mode: e.mode, amountPaise: e.amountPaise, entryDate: e.entryDate, category: e.category, note: e.note, fileId: e.fileId, replacesId: id, createdBy: c.uid }, m);
      await this.core.log(c, 'cash.restore', `Brought back cashbook ${e.direction.toLowerCase()} ${rupees(e.amountPaise)}${e.category ? `: ${e.category}` : ''}`, m);
      return { id: back.id };
    });
  }

  // ── Telling the customer ──
  private shop(c: Ctx): Promise<Row> { return this.db.one(`SELECT name, upi_id, message_lang FROM khata.businesses WHERE id=$1`, [c.bid]) as Promise<Row>; }
  async entryMessage(c: Ctx, id: string) {
    const e = await this.db.one(`SELECT kind, amount_paise, entry_date, party_id FROM khata.ledger_entries WHERE business_id=$1 AND id=$2 AND voided_at IS NULL`, [c.bid, id]);
    if (!e) throw new NotFoundException('Entry not found');
    const [shop, p] = await Promise.all([this.shop(c), this.core.party(c, e.partyId)]);
    return { name: p.name as string, ...entryMessage(shop, p, e) };
  }
  async billMessage(c: Ctx, id: string) {
    const b = await this.db.one(`SELECT type, number, bill_date, total_paise, paid_paise, party_id, party_name, cancelled_at FROM khata.bills WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!b) throw new NotFoundException('Bill not found');
    if (b.cancelledAt || !['SALE', 'ESTIMATE'].includes(b.type)) throw new BadRequestException('Only sale bills and estimates are sent to customers');
    const [shop, p] = await Promise.all([this.shop(c), b.partyId ? this.core.party(c, b.partyId) : undefined]);
    return { name: p || b.partyName !== 'Cash sale' ? b.partyName as string : '', ...billMessage(shop, b, p) };
  }
}
