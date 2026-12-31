import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { createInterface } from 'readline';
import { Readable } from 'stream';
import { createGunzip, createGzip } from 'zlib';
import { EntityManager } from 'typeorm';
import { Db, Row, enterShop } from './common/db';
import { lock, unlock } from './common/secrets';
import { niceDay, todayIST } from './common/util';
import { AuthUser } from './login';
import { CoreService, SIGNED } from './core.service';

export const MAX_BACKUP_MB = 25;
const MARK = 'KHATA-BACKUP-1\n';
const ROWS = 500;

/**
 * What a backup holds, in the order it goes back in: a table comes after the ones it points to.
 * `skip` columns stay behind. They are links and PINs, photos, and numbers the database works out again.
 */
export const KEPT: { table: string; skip?: string[]; only?: string; back?: Row }[] = [
  { table: 'item_groups' }, { table: 'items', skip: ['photo_file_id'] }, { table: 'locations' }, { table: 'price_lists' }, { table: 'price_list_items' },
  { table: 'parties', skip: ['share_token', 'share_expires_on', 'share_pin_hash', 'share_pin_tries'] }, { table: 'party_notes' }, { table: 'coupons' },
  { table: 'purchase_orders' }, { table: 'purchase_order_lines' }, { table: 'bills', skip: ['file_id'] }, { table: 'bill_lines' }, { table: 'bill_revisions', skip: ['id'] }, { table: 'bill_counters' }, { table: 'bill_drafts' }, { table: 'old_bills' },
  { table: 'ledger_entries', skip: ['file_id'] }, { table: 'employees' }, { table: 'attendance' }, { table: 'employee_payments' }, { table: 'cash_entries', skip: ['file_id'] }, { table: 'daily_closings' }, { table: 'loyalty_entries' },
  { table: 'stock_batches' }, { table: 'stock_transfers' }, { table: 'stock_moves' }, { table: 'stock_counts' }, { table: 'stock_count_lines' },
  // Nothing acts by itself in a shop that was just loaded back: the old one may still be running too.
  { table: 'reminder_rules', back: { enabled: false } }, { table: 'reminders', skip: ['provider_id'], only: `status NOT IN ('READY','QUEUED')` }, { table: 'repeats', back: { auto: false } }, { table: 'planned_payments' }, { table: 'bill_repeats', back: { auto: false } },
  { table: 'shifts' }, { table: 'work_days' }, { table: 'store_orders', skip: ['track_token'] }, { table: 'ratings' },
];
/** Not in a backup, and why. A test fails when a new table is in neither list. */
export const LEFT_OUT: Record<string, string> = {
  businesses: 'kept as the first line', files: 'photos would make the file huge', members: 'people are invited again', roles: 'people are invited again', stock_levels: 'worked out from the stock moves',
  storefronts: 'the address may still be in use', gateways: 'holds payment keys', api_keys: 'holds keys', payment_links: 'belong to the payment account', approvals: 'only matter while waiting', activity: 'names who did what in the old shop',
  notifications: 'old news', exports: 'files', jobs: 'the server\'s own list', plans: 'the same for every shop', subscriptions: 'belongs to the old shop', subscription_payments: 'belongs to the old shop', tickets: 'talks with support', ticket_messages: 'talks with support',
};
const SHOP_SKIP = ['id', 'owner_id', 'logo_file_id', 'created_at', 'updated_at', 'deleted_at'];

/** A shop in one encrypted file, and back again. Only the person who made the file can load it, and it always becomes a new shop. */
@Injectable()
export class BackupService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  private async columns(m?: EntityManager) {
    const out: Record<string, Record<string, string>> = {};
    for (const c of await this.db.q(`SELECT table_name, column_name, udt_name FROM information_schema.columns WHERE table_schema='khata'`, [], m)) (out[c.tableName] ??= {})[c.columnName] = c.udtName;
    return out;
  }

  async make(bid: string, uid: string): Promise<Buffer> {
    const cols = await this.columns(), gz = createGzip({ level: 9 }), parts: Buffer[] = [];
    const done = new Promise<void>((resolve, reject) => gz.on('data', (b: Buffer) => parts.push(b)).on('end', resolve).on('error', reject));
    const write = (o: object) => new Promise<void>((resolve) => { if (gz.write(`${JSON.stringify(o)}\n`)) resolve(); else gz.once('drain', resolve); });
    await this.db.tx(async (m) => {
      // One picture of the shop, even while people keep working.
      await m.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const pick = (table: string, skip: string[] = []) => `jsonb_build_object(${Object.keys(cols[table]).filter((c) => c !== 'business_id' && !skip.includes(c)).map((c) => `'${c}', x.${c}`).join(', ')}) AS row`;
      const shop = (await this.db.one(`SELECT ${pick('businesses', SHOP_SKIP)} FROM khata.businesses x WHERE id=$1`, [bid], m))!.row;
      await write({ made: todayIST(), shop });
      for (const { table, skip, only } of KEPT) {
        const order = ['created_at', 'position', 'id'].filter((c) => cols[table][c]).join(', ') || '1';
        await m.query(`DECLARE rows NO SCROLL CURSOR FOR SELECT ${pick(table, skip)} FROM khata.${table} x WHERE business_id='${bid}' ${only ? `AND ${only}` : ''} ORDER BY ${order}`);
        for (;;) {
          const rows = await this.db.q(`FETCH ${ROWS} FROM rows`, [], m);
          if (rows.length) await write({ table, rows: rows.map((r) => r.row) });
          if (rows.length < ROWS) break;
        }
        await m.query('CLOSE rows');
      }
    });
    gz.end();
    await done;
    const file = Buffer.concat([Buffer.from(MARK), lock(Buffer.concat(parts), 'shop-backup', uid)]);
    if (file.length > MAX_BACKUP_MB * 1024 * 1024) throw new Error(`The backup is larger than ${MAX_BACKUP_MB} MB`);
    return file;
  }

  async restore(u: AuthUser, file?: Buffer) {
    if (!file?.subarray(0, MARK.length).equals(Buffer.from(MARK))) throw new BadRequestException('This is not a Khata backup file. Choose the .khata file you saved');
    // Checked as a whole before a single byte of it is used.
    const zipped = unlock(file.subarray(MARK.length), 'shop-backup', u.id);
    if (!zipped) throw new BadRequestException('This backup was made with another login, or the file was changed. Sign in with the number that made it.');
    const salt = randomBytes(16);
    // Every id becomes a new one, always the same for the same old id, so rows still point at each other.
    const fresh = (id: string) => {
      const b = createHash('sha256').update(salt).update(id).digest();
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      return b.toString('hex', 0, 16).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    };
    const deep = (v: unknown): unknown => typeof v === 'string' ? (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v) ? fresh(v) : v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v;

    return this.db.tx(async (m) => {
      if (!(await this.db.one(`SELECT pg_try_advisory_xact_lock(hashtext('restore'), hashtext($1)) AS mine`, [u.id], m))!.mine) throw new ConflictException('A backup is already being loaded. Wait for it to finish.');
      const cols = await this.columns(m), bid = randomUUID(), count: Record<string, number> = {};
      const put = async (table: string, rows: Row[], back: Row = {}) => {
        const kinds = cols[table], names = Object.keys(rows[0]).filter((k) => kinds[k] && k !== 'business_id');
        const data = rows.map((r) => Object.fromEntries(names.map((k) => [k, k in back ? back[k] : r[k] === null ? null : k.endsWith('_by') ? u.id : kinds[k] === 'uuid' ? fresh(r[k]) : kinds[k] === 'jsonb' ? deep(r[k]) : r[k]])));
        await m.query(`INSERT INTO khata.${table} (business_id, ${names.join(', ')}) SELECT $1, ${names.join(', ')} FROM jsonb_populate_recordset(NULL::khata.${table}, $2::jsonb)`, [bid, JSON.stringify(data)]);
        count[table] = (count[table] ?? 0) + rows.length;
      };

      let made = '', name = '';
      const lines = createInterface({ input: Readable.from([zipped]).pipe(createGunzip()), crlfDelay: Infinity });
      for await (const text of lines) {
        const l = JSON.parse(text) as { made?: string; shop?: Row; table?: string; rows?: Row[] };
        if (l.shop) {
          made = l.made!;
          const old = Object.fromEntries(Object.entries(l.shop).filter(([k]) => cols.businesses[k] && !SHOP_SKIP.includes(k)));
          const taken = await this.db.one(`SELECT 1 AS yes FROM khata.businesses WHERE owner_id=$1 AND deleted_at IS NULL AND lower(name)=lower($2)`, [u.id, old.name], m);
          name = taken ? `${String(old.name).slice(0, 80)} (backup of ${niceDay(made)})` : old.name;
          await this.core.openShop(u, m, async (owner) => { await m.query(`INSERT INTO khata.businesses (id, owner_id, ${Object.keys(old).join(', ')}) SELECT $1, $2, ${Object.keys(old).join(', ')} FROM jsonb_populate_record(NULL::khata.businesses, $3::jsonb)`, [bid, owner, JSON.stringify({ ...old, name })]); return { id: bid }; });
          // From here on Postgres itself refuses to touch any other shop.
          await enterShop(m, bid);
          // Balances and stock come with the file. Counting them again for every single row would take minutes.
          await m.query(`SET LOCAL app.loading='on'`);
        } else {
          const kept = KEPT.find((k) => k.table === l.table);
          if (kept && l.rows?.length) await put(kept.table, l.rows, kept.back);
        }
      }
      if (!name) throw new BadRequestException('This backup is empty');
      await m.query(`INSERT INTO khata.stock_levels (business_id, item_id, location_id, batch_id, qty_milli) SELECT business_id, item_id, location_id, batch_id, sum(qty_milli) FROM khata.stock_moves WHERE business_id=$1 AND voided_at IS NULL GROUP BY 1,2,3,4`, [bid]);
      // A shop whose books do not add up is worse than none: everything is taken back.
      // One pass over each list, however large: Postgres knows nothing yet about rows this new and would pick a slow way to join them.
      const differ = async (whole: string, parts: string) => (await this.db.one(`SELECT count(*) AS n_count FROM (SELECT id FROM (${whole} UNION ALL ${parts}) x GROUP BY id HAVING sum(n)<>0) y`, [bid], m))!.nCount;
      const off = await differ(`SELECT id, balance_paise AS n FROM khata.parties WHERE business_id=$1`, `SELECT e.party_id, -(${SIGNED}) FROM khata.ledger_entries e WHERE e.business_id=$1 AND e.voided_at IS NULL`);
      const short = await differ(`SELECT id, stock_milli AS n FROM khata.items WHERE business_id=$1`, `SELECT item_id, -qty_milli FROM khata.stock_levels WHERE business_id=$1`);
      if (off || short) throw new Error(`Restore does not add up: ${off} balances and ${short} stocks differ`);
      await this.core.log({ bid, uid: u.id, name: '', role: 'OWNER', can: [] }, 'shop.restore', `Loaded back from the backup of ${niceDay(made)}`, m);
      return { id: bid, name, made, parties: count.parties ?? 0, items: count.items ?? 0, bills: count.bills ?? 0, entries: count.ledger_entries ?? 0 };
    });
  }
}
