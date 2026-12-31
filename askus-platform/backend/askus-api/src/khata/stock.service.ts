import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { niceDay, todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, isUnique, like } from './core.service';
import { ItemGroupDto, ItemPatch, ItemQuery, LabelsDto, NewItemDto, PriceListDto, StockDto, TransferDto } from './dto';

/** One change to stock. Positive comes in, negative goes out. */
export interface Move { itemId: string; qtyMilli: number; reason: 'OPENING' | 'IN' | 'OUT' | 'BILL' | 'TRANSFER'; moveDate: string; locationId?: string | null; batchNo?: string | null; expiryDate?: string | null; billId?: string; transferId?: string; note?: string | null }
export interface Used { batchId: string | null; batchNo: string | null; expiryDate: string | null; qtyMilli: number }

@Injectable()
export class StockService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  // ── Items ──
  items(c: Ctx, q: ItemQuery = {}) {
    // Every word has to be in the name, in any order, so "shirt red" finds "Shirt, L, Red".
    const words = (q.q ?? '').split(/[\s,]+/).map((w) => like(w)).filter(Boolean);
    return this.db.q(`SELECT i.*, g.name AS group_name, g.option_names FROM khata.items i LEFT JOIN khata.item_groups g ON g.id=i.group_id ${q.sort ? `LEFT JOIN (SELECT l.item_id, count(*) AS n FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.type='SALE' AND b.cancelled_at IS NULL AND b.bill_date>current_date-30 GROUP BY 1) s ON s.item_id=i.id` : ''} WHERE i.business_id=$1 AND i.archived_at IS ${q.archived === 'true' ? 'NOT ' : ''}NULL
      AND ($2::text IS NULL OR i.name ILIKE ALL($6::text[]) OR i.sku ILIKE $2 OR i.hsn ILIKE $2 OR i.category ILIKE $2 OR i.barcode=$3) ORDER BY COALESCE(i.barcode=$3, false) DESC, ${q.sort ? 'COALESCE(s.n,0) DESC,' : ''} lower(COALESCE(g.name, i.name)), i.position, i.created_at, i.id LIMIT $4 OFFSET $5`,
      [c.bid, like(q.q), q.q?.trim() || null, q.limit ?? 5000, q.offset ?? 0, words]);
  }
  async item(c: Ctx, id: string): Promise<Row> {
    const i = await this.db.one(`SELECT i.*, g.name AS group_name, g.option_names FROM khata.items i LEFT JOIN khata.item_groups g ON g.id=i.group_id WHERE i.business_id=$1 AND i.id=$2`, [c.bid, id]);
    if (!i) throw new NotFoundException('Item not found');
    const [moves, levels] = await Promise.all([
      this.db.q(`SELECT s.id, s.qty_milli, s.reason, s.note, s.move_date, s.created_at, s.bill_id, b.number AS bill_number, b.type AS bill_type, l.name AS location_name, t.batch_no
        FROM khata.stock_moves s LEFT JOIN khata.bills b ON b.id=s.bill_id LEFT JOIN khata.locations l ON l.id=s.location_id LEFT JOIN khata.stock_batches t ON t.id=s.batch_id
        WHERE s.business_id=$1 AND s.item_id=$2 AND s.voided_at IS NULL ORDER BY s.move_date DESC, s.created_at DESC LIMIT 100`, [c.bid, id]),
      this.levels(c, id),
    ]);
    return { ...i, moves, levels };
  }
  /** Where stock is now, by place and batch. */
  levels(c: Ctx, itemId?: string) {
    return this.db.q(`SELECT v.item_id, i.name, i.unit, v.location_id, l.name AS location_name, t.batch_no, t.expiry_date, v.qty_milli FROM khata.stock_levels v JOIN khata.items i ON i.id=v.item_id AND i.archived_at IS NULL
      LEFT JOIN khata.locations l ON l.id=v.location_id LEFT JOIN khata.stock_batches t ON t.id=v.batch_id
      WHERE v.business_id=$1 AND v.qty_milli<>0 AND ($2::uuid IS NULL OR v.item_id=$2) ORDER BY lower(i.name), l.name NULLS FIRST, t.expiry_date NULLS LAST`, [c.bid, itemId ?? null]);
  }
  private async save<T>(work: () => Promise<T>) {
    try { return await work(); } catch (e) {
      if (isUnique(e)) throw new ConflictException(isUnique(e, 'items_variant_uq') ? 'There is already one with the same size or colour' : 'Another item already has this barcode');
      throw e;
    }
  }
  async createItem(c: Ctx, d: NewItemDto) {
    const { openingMilli, ...data } = d;
    if (data.photoFileId) await this.core.requireFile(c, data.photoFileId);
    const id = await this.save(() => this.db.tx(async (m) => {
      const i = await this.db.insert('khata.items', { ...data, businessId: c.bid }, m);
      if (openingMilli && i.kind === 'PRODUCT') await this.move(c, m, [{ itemId: i.id, qtyMilli: openingMilli, reason: 'OPENING', note: 'Opening stock', moveDate: todayIST() }]);
      await this.core.log(c, 'item.create', `Added item ${d.name}`, m);
      return i.id as string;
    }));
    return this.item(c, id);
  }
  async patchItem(c: Ctx, id: string, d: ItemPatch) {
    if (d.photoFileId) await this.core.requireFile(c, d.photoFileId);
    if (d.name && (await this.db.one(`SELECT 1 AS ok FROM khata.items WHERE business_id=$1 AND id=$2 AND group_id IS NOT NULL AND name<>$3`, [c.bid, id, d.name]))) throw new BadRequestException('Its name comes from its sizes and colours. Change it there.');
    const i = await this.save(() => this.db.update('khata.items', c.bid, id, d));
    if (!i) throw new NotFoundException('Item not found');
    await this.core.log(c, 'item.update', `Updated item ${i.name}`);
    return this.item(c, id);
  }
  async archiveItem(c: Ctx, id: string, archived: boolean) {
    const i = await this.save(() => this.db.one(`UPDATE khata.items SET archived_at=${archived ? 'now()' : 'NULL'} WHERE business_id=$1 AND id=$2 RETURNING name`, [c.bid, id]));
    if (!i) throw new NotFoundException('Item not found');
    await this.core.log(c, 'item.archive', `${archived ? 'Archived' : 'Restored'} item ${i.name}`);
    return this.item(c, id);
  }

  // ── Sizes and colours ──
  async group(c: Ctx, id: string): Promise<Row> {
    const g = await this.db.one(`SELECT id, name, option_names FROM khata.item_groups WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!g) throw new NotFoundException('Item not found');
    return { ...g, items: await this.db.q(`SELECT * FROM khata.items WHERE business_id=$1 AND group_id=$2 AND archived_at IS NULL ORDER BY position, created_at, id`, [c.bid, id]) };
  }
  /** Saves the whole set. An item the shop already had can join as one of the sizes, and keeps its stock and history. */
  async saveGroup(c: Ctx, d: ItemGroupDto, id?: string) {
    const { name, optionNames, variants, removeIds = [], ...shared } = d;
    if (variants.some((v) => v.options.length !== optionNames.length)) throw new BadRequestException(`Fill in ${optionNames.join(' and ')} on every line`);
    if (new Set(variants.map((v) => v.options.join('\n').toLowerCase())).size !== variants.length) throw new BadRequestException(`Two lines have the same ${optionNames.join(' and ')}`);
    if (shared.photoFileId) await this.core.requireFile(c, shared.photoFileId);
    const saved = await this.save(() => this.db.tx(async (m) => {
      const g = id ? await this.db.update('khata.item_groups', c.bid, id, { name, optionNames }, m) : await this.db.insert('khata.item_groups', { businessId: c.bid, name, optionNames }, m);
      if (!g) throw new NotFoundException('Item not found');
      const listed = variants.map((v) => v.itemId).filter((x): x is string => !!x);
      const now = await this.db.q(`SELECT id, group_id, kind, name FROM khata.items WHERE business_id=$1 AND archived_at IS NULL AND (group_id=$2 OR id=ANY($3)) ORDER BY id FOR UPDATE`, [c.bid, g.id, listed], m);
      if (now.some((i) => i.groupId === g.id && !listed.includes(i.id) && !removeIds.includes(i.id))) throw new ConflictException('Someone else just changed these. Open them again.');
      const known = new Map(now.map((i) => [i.id, i]));
      for (const x of listed) {
        const i = known.get(x);
        if (!i || i.kind !== 'PRODUCT') throw new BadRequestException('Only a product in your list can have sizes and colours');
        if (i.groupId && i.groupId !== g.id) throw new BadRequestException(`${i.name} already belongs to another item`);
      }
      const gone = now.filter((i) => i.groupId === g.id && removeIds.includes(i.id) && !listed.includes(i.id)).map((i) => i.id);
      if (gone.length) await this.db.q(`UPDATE khata.items SET archived_at=now() WHERE business_id=$1 AND id=ANY($2)`, [c.bid, gone], m);
      // Every one left is written again below. Cleared first, so two sizes can swap names in one save.
      await this.db.q(`UPDATE khata.items SET options=ARRAY[left(id::text, 24)] WHERE business_id=$1 AND group_id=$2 AND archived_at IS NULL`, [c.bid, g.id], m);
      for (const [position, { itemId, openingMilli, ...v }] of variants.entries()) {
        const row = { ...shared, ...v, position, groupId: g.id, name: `${name}, ${v.options.join(', ')}` };
        if (itemId) await this.db.update('khata.items', c.bid, itemId, row, m);
        else {
          const i = await this.db.insert('khata.items', { ...row, kind: 'PRODUCT', businessId: c.bid }, m);
          if (openingMilli) await this.move(c, m, [{ itemId: i.id, qtyMilli: openingMilli, reason: 'OPENING', note: 'Opening stock', moveDate: todayIST() }]);
        }
      }
      await this.core.log(c, 'item.group', `Saved ${name} in ${variants.length} ${variants.length === 1 ? 'kind' : 'kinds'}`, m);
      return g.id as string;
    }));
    return this.group(c, saved);
  }

  // ── Moving stock ──
  /**
   * The only place stock changes. Items are locked in id order, so two bills at once cannot both sell the last piece
   * and cannot block each other. Stock of an item with batches leaves by the earliest expiry date.
   * Returns, for each move, the batches it used.
   */
  async move(c: Ctx, m: EntityManager, moves: Move[]): Promise<Used[][]> {
    const ids = [...new Set(moves.map((x) => x.itemId))];
    const items = new Map((await this.db.q(`SELECT id, name, unit, track_batches FROM khata.items WHERE business_id=$1 AND id=ANY($2) ORDER BY id FOR NO KEY UPDATE`, [c.bid, ids], m)).map((i) => [i.id, i]));
    const places = [...new Set(moves.map((x) => x.locationId).filter(Boolean))];
    if (places.length && (await this.db.q(`SELECT id FROM khata.locations WHERE business_id=$1 AND id=ANY($2) AND archived_at IS NULL`, [c.bid, places], m)).length !== places.length) throw new BadRequestException('Choose a stock location');
    const out: Used[][] = [];
    for (const x of moves) {
      const item = items.get(x.itemId);
      if (!item) throw new BadRequestException('An item no longer exists');
      const used: Used[] = [];
      let left = x.qtyMilli;
      if (x.batchNo) {
        const b = (await this.db.one(`INSERT INTO khata.stock_batches AS t (business_id, item_id, batch_no, expiry_date) VALUES ($1,$2,$3,$4)
          ON CONFLICT (item_id, batch_no) DO UPDATE SET expiry_date=COALESCE(EXCLUDED.expiry_date, t.expiry_date) RETURNING *`, [c.bid, x.itemId, x.batchNo, x.expiryDate ?? null], m))!;
        used.push({ batchId: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyMilli: left });
        left = 0;
      } else if (left < 0 && item.trackBatches) {
        const have = await this.db.q(`SELECT v.batch_id, v.qty_milli, t.batch_no, t.expiry_date FROM khata.stock_levels v JOIN khata.stock_batches t ON t.id=v.batch_id
          WHERE v.item_id=$1 AND v.location_id IS NOT DISTINCT FROM $2 AND v.qty_milli>0 ORDER BY t.expiry_date NULLS LAST, t.created_at`, [x.itemId, x.locationId ?? null], m);
        for (const b of have) {
          if (!left) break;
          const take = Math.min(b.qtyMilli, -left);
          used.push({ batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyMilli: -take });
          left += take;
        }
      }
      if (left) used.push({ batchId: null, batchNo: null, expiryDate: null, qtyMilli: left });
      for (const u of used) {
        await this.db.insert('khata.stock_moves', { businessId: c.bid, itemId: x.itemId, qtyMilli: u.qtyMilli, reason: x.reason, billId: x.billId, transferId: x.transferId, locationId: x.locationId, batchId: u.batchId, note: x.note, moveDate: x.moveDate, createdBy: c.uid }, m);
      }
      out.push(used);
    }
    await this.refuseNegative(c, m, moves.filter((x) => x.qtyMilli < 0).map((x) => x.itemId));
    return out;
  }
  /** Unless the shop allows it, stock that is going out cannot end below zero anywhere. */
  async refuseNegative(c: Ctx, m: EntityManager, itemIds: string[]) {
    if (!itemIds.length) return;
    const bad = await this.db.one(`SELECT i.name, i.unit, l.name AS location_name, sum(v.qty_milli)::bigint AS left_milli FROM khata.stock_levels v JOIN khata.items i ON i.id=v.item_id JOIN khata.businesses b ON b.id=v.business_id
      LEFT JOIN khata.locations l ON l.id=v.location_id WHERE v.business_id=$1 AND v.item_id=ANY($2) AND NOT b.allow_negative_stock GROUP BY i.id, i.name, i.unit, l.id, l.name HAVING min(v.qty_milli)<0 LIMIT 1`, [c.bid, itemIds], m);
    if (bad) throw new BadRequestException(`Not enough ${bad.name}${bad.locationName ? ` in ${bad.locationName}` : ''}${bad.leftMilli < 0 ? `: ${-bad.leftMilli / 1000} ${bad.unit} short` : ''}. Add stock first, or allow selling without stock in Settings.`);
  }
  async adjustStock(c: Ctx, id: string, d: StockDto) {
    const i = await this.db.one(`SELECT kind, name, unit FROM khata.items WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!i) throw new NotFoundException('Item not found');
    if (i.kind !== 'PRODUCT') throw new BadRequestException('A service has no stock');
    await this.db.tx(async (m) => {
      await this.move(c, m, [{ ...d, itemId: id, qtyMilli: d.reason === 'IN' ? d.qtyMilli : -d.qtyMilli }]);
      await this.core.log(c, 'stock.adjust', `Stock ${d.reason.toLowerCase()} ${d.qtyMilli / 1000} ${i.unit}: ${i.name}`, m);
    });
    return this.item(c, id);
  }

  // ── Locations ──
  locations(c: Ctx) {
    return this.db.q(`SELECT id, name FROM khata.locations WHERE business_id=$1 AND archived_at IS NULL ORDER BY lower(name)`, [c.bid]);
  }
  async saveLocation(c: Ctx, name: string, id?: string) {
    try {
      const l = id ? await this.db.update('khata.locations', c.bid, id, { name }) : await this.db.insert('khata.locations', { businessId: c.bid, name });
      if (!l) throw new NotFoundException('Location not found');
      await this.core.log(c, 'location.save', `${id ? 'Renamed' : 'Added'} stock location ${name}`);
      return { id: l.id, name: l.name };
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('There is already a location with this name');
      throw e;
    }
  }
  async removeLocation(c: Ctx, id: string) {
    const l = await this.db.one(`UPDATE khata.locations SET archived_at=now() WHERE business_id=$1 AND id=$2 AND archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM khata.stock_levels WHERE location_id=$2 AND qty_milli<>0) RETURNING name`, [c.bid, id]);
    if (!l) throw new BadRequestException('Move the stock out of this location first');
    await this.core.log(c, 'location.remove', `Removed stock location ${l.name}`);
  }
  transfers(c: Ctx) {
    return this.db.q(`SELECT t.id, t.move_date, t.note, f.name AS from_name, o.name AS to_name, m.name AS by_name,
        (SELECT json_agg(json_build_object('name', i.name, 'unit', i.unit, 'qtyMilli', x.q) ORDER BY i.name) FROM (SELECT item_id, sum(qty_milli) AS q FROM khata.stock_moves WHERE transfer_id=t.id AND qty_milli>0 GROUP BY 1) x JOIN khata.items i ON i.id=x.item_id) AS lines
      FROM khata.stock_transfers t LEFT JOIN khata.locations f ON f.id=t.from_location_id LEFT JOIN khata.locations o ON o.id=t.to_location_id LEFT JOIN khata.members m ON m.business_id=t.business_id AND m.user_id=t.created_by
      WHERE t.business_id=$1 ORDER BY t.move_date DESC, t.created_at DESC LIMIT 100`, [c.bid]);
  }
  async transfer(c: Ctx, d: TransferDto) {
    const { lines, ...head } = d;
    if ((d.fromLocationId ?? null) === (d.toLocationId ?? null)) throw new BadRequestException('Choose two different places');
    try {
      await this.db.tx(async (m) => {
        const t = await this.db.insert('khata.stock_transfers', { ...head, businessId: c.bid, createdBy: c.uid }, m);
        const at = { reason: 'TRANSFER' as const, moveDate: d.moveDate, transferId: t.id, note: d.note };
        const used = await this.move(c, m, lines.map((l) => ({ ...at, itemId: l.itemId, qtyMilli: -l.qtyMilli, locationId: d.fromLocationId })));
        // The same batches arrive at the other place.
        await this.move(c, m, lines.flatMap((l, i) => used[i].map((u) => ({ ...at, itemId: l.itemId, qtyMilli: -u.qtyMilli, locationId: d.toLocationId, batchNo: u.batchNo }))));
        await this.core.log(c, 'stock.transfer', `Moved ${lines.length} ${lines.length === 1 ? 'item' : 'items'} between locations`, m);
      });
    } catch (e) {
      if (!(d.clientId && isUnique(e))) throw e;
    }
    return this.transfers(c);
  }
  expiring(c: Ctx, days: number) {
    return this.db.q(`SELECT i.id AS item_id, i.name, i.unit, t.batch_no, t.expiry_date, l.name AS location_name, v.qty_milli FROM khata.stock_levels v JOIN khata.stock_batches t ON t.id=v.batch_id JOIN khata.items i ON i.id=v.item_id
      LEFT JOIN khata.locations l ON l.id=v.location_id WHERE v.business_id=$1 AND v.qty_milli>0 AND t.expiry_date <= $2::date + $3::int ORDER BY t.expiry_date, lower(i.name) LIMIT 500`, [c.bid, todayIST(), days]);
  }

  // ── Price lists ──
  priceLists(c: Ctx) {
    return this.db.q(`SELECT l.id, l.name, (SELECT count(*) FROM khata.price_list_items x WHERE x.price_list_id=l.id) AS item_count, (SELECT count(*) FROM khata.parties p WHERE p.price_list_id=l.id AND p.archived_at IS NULL) AS party_count
      FROM khata.price_lists l WHERE l.business_id=$1 ORDER BY lower(l.name)`, [c.bid]);
  }
  async priceList(c: Ctx, id: string) {
    const l = await this.db.one(`SELECT id, name FROM khata.price_lists WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!l) throw new NotFoundException('Price list not found');
    return { ...l, items: await this.db.q(`SELECT item_id, price_paise FROM khata.price_list_items WHERE business_id=$1 AND price_list_id=$2`, [c.bid, id]) };
  }
  async savePriceList(c: Ctx, d: PriceListDto, id?: string) {
    try {
      const saved = await this.db.tx(async (m) => {
        const l = id ? await this.db.update('khata.price_lists', c.bid, id, { name: d.name }, m) : await this.db.insert('khata.price_lists', { businessId: c.bid, name: d.name }, m);
        if (!l) throw new NotFoundException('Price list not found');
        await this.db.q(`DELETE FROM khata.price_list_items WHERE price_list_id=$1`, [l.id], m);
        const n = await this.db.q(`INSERT INTO khata.price_list_items SELECT $1, $2, i.id, x.p FROM unnest($3::uuid[], $4::bigint[]) x(i, p) JOIN khata.items i ON i.id=x.i AND i.business_id=$1 RETURNING item_id`, [c.bid, l.id, d.items.map((x) => x.itemId), d.items.map((x) => x.pricePaise)], m);
        if (n.length !== d.items.length) throw new BadRequestException('An item no longer exists');
        await this.core.log(c, 'price.save', `Saved price list ${d.name}`, m);
        return l.id as string;
      });
      return this.priceList(c, saved);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('There is already a price list with this name');
      throw e;
    }
  }
  async removePriceList(c: Ctx, id: string) {
    await this.db.tx(async (m) => {
      await this.db.q(`UPDATE khata.parties SET price_list_id=NULL WHERE business_id=$1 AND price_list_id=$2`, [c.bid, id], m);
      const [l] = await this.db.q(`DELETE FROM khata.price_lists WHERE business_id=$1 AND id=$2 RETURNING name`, [c.bid, id], m);
      if (!l) throw new NotFoundException('Price list not found');
      await this.core.log(c, 'price.remove', `Removed price list ${l.name}`, m);
    });
  }

  // ── What each supplier charges ──
  /** One row for each supplier an item was bought from, cheapest last price first. Prices are per unit, after discount and before GST. */
  supplierPrices(c: Ctx, o: { itemId?: string; from?: string; to?: string }) {
    return this.db.q(`WITH x AS (SELECT l.item_id, b.party_id, b.bill_date, b.created_at, l.qty_milli, round(l.taxable_paise*1000.0/l.qty_milli)::bigint AS unit_paise FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id
          WHERE b.business_id=$1 AND b.type='PURCHASE' AND b.cancelled_at IS NULL AND l.item_id IS NOT NULL AND ($2::uuid IS NULL OR l.item_id=$2) AND b.bill_date BETWEEN COALESCE($3::date,'2000-01-01') AND COALESCE($4::date,'2100-01-01')),
        s AS (SELECT item_id, party_id, count(*) AS bought_count, sum(qty_milli)::bigint AS qty_milli, min(unit_paise) AS lowest_paise, max(bill_date) AS last_date, (array_agg(unit_paise ORDER BY bill_date DESC, created_at DESC))[1] AS last_paise FROM x GROUP BY 1,2)
      SELECT s.*, i.name, i.unit, p.name AS party_name, count(*) OVER (PARTITION BY s.item_id) AS supplier_count, min(s.last_paise) OVER (PARTITION BY s.item_id) AS cheapest_paise
      FROM s JOIN khata.items i ON i.id=s.item_id JOIN khata.parties p ON p.id=s.party_id ORDER BY lower(i.name), i.id, s.last_paise, s.last_date DESC LIMIT 20000`, [c.bid, o.itemId ?? null, o.from ?? null, o.to ?? null]);
  }

  // ── Barcodes ──
  /** Gives an item without a barcode a number of the shop's own: 13 digits starting with 2, the range kept for use inside a shop. */
  async makeBarcode(c: Ctx, id: string) {
    const barcode = await this.db.tx(async (m) => {
      const i = await this.db.one(`SELECT barcode, name FROM khata.items WHERE business_id=$1 AND id=$2 FOR NO KEY UPDATE`, [c.bid, id], m);
      if (!i) throw new NotFoundException('Item not found');
      if (i.barcode) return i.barcode as string;
      const n = await this.db.one(`INSERT INTO khata.bill_counters (business_id, series, last_no) VALUES ($1,'BARCODE',1) ON CONFLICT (business_id, series) DO UPDATE SET last_no=khata.bill_counters.last_no+1 RETURNING last_no`, [c.bid], m);
      const body = `20${String(n!.lastNo).padStart(10, '0')}`;
      const sum = [...body].reduce((s, x, k) => s + Number(x) * (k % 2 ? 3 : 1), 0);
      const code = body + ((10 - (sum % 10)) % 10);
      await this.db.q(`UPDATE khata.items SET barcode=$2, updated_at=now() WHERE id=$1`, [id, code], m);
      return code;
    });
    return { barcode };
  }
  async labels(c: Ctx, d: LabelsDto) {
    const items = new Map((await this.db.q(`SELECT id, name, barcode, sale_price_paise, unit, tax_inclusive, gst_bps FROM khata.items WHERE business_id=$1 AND id=ANY($2)`, [c.bid, d.rows.map((r) => r.itemId)])).map((i) => [i.id, i]));
    const out = [];
    for (const r of d.rows) {
      const i = items.get(r.itemId);
      if (!i) throw new BadRequestException('An item no longer exists');
      i.barcode ??= (await this.makeBarcode(c, i.id)).barcode;
      for (let n = 0; n < r.copies; n++) out.push(i);
    }
    if (out.length > 2000) throw new BadRequestException('Print up to 2,000 labels at a time');
    return out;
  }
}
/** What to print on a bill line about the batches it used. */
export const batchText = (used: Used[]) => used.filter((u) => u.batchNo).map((u) => `${u.batchNo}${u.expiryDate ? ` exp ${niceDay(u.expiryDate).slice(3)}` : ''}`).join(', ').slice(0, 120) || null;
