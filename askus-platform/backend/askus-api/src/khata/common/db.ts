import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import { isUUID } from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';

const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
const NUMERIC = /(Paise|Milli|Bps|Count)$/;
const DAY = /(Date|On|Until|Day)$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** snake_case row -> camelCase object; bigints and sums become numbers, `date` columns become YYYY-MM-DD. */
function mapRow(row: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const key = camel(k);
    if (typeof v === 'string' && NUMERIC.test(key)) out[key] = Number(v);
    else if (v instanceof Date && DAY.test(key)) out[key] = `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    else out[key] = v;
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

/** The shop the current request or job is working for. */
export const shopScope = new AsyncLocalStorage<string>();
/** Inside a shop, Postgres itself hides every other shop's rows, even if a query forgets to ask for the right one. */
const enter = (shop = shopScope.getStore()) => {
  if (!shop) return '';
  if (!isUUID(shop)) throw new Error('Not a shop id');
  return `SET LOCAL ROLE khata_shop; SET LOCAL app.shop='${shop}'`;
};
/** For a shop that is made in the same transaction. */
export const enterShop = (m: EntityManager, shop: string) => m.query(enter(shop));

@Injectable()
export class Db {
  constructor(private readonly ds: DataSource) {}

  tx<T>(fn: (m: EntityManager) => Promise<T>) {
    const scope = enter();
    return this.ds.transaction(async (m) => {
      if (scope) await m.query(scope);
      return fn(m);
    });
  }

  async q<T = Row>(sql: string, params: unknown[] = [], m?: EntityManager): Promise<T[]> {
    if (!m && shopScope.getStore()) return this.tx((t) => this.q<T>(sql, params, t));
    const res = await (m ?? this.ds.manager).query(sql, params);
    // For UPDATE/DELETE the driver answers [rows, affected].
    const rows = Array.isArray(res) && res.length === 2 && Array.isArray(res[0]) && typeof res[1] === 'number' ? res[0] : res;
    return (rows as Row[]).map(mapRow) as T[];
  }

  async one<T = Row>(sql: string, params: unknown[] = [], m?: EntityManager): Promise<T | undefined> {
    return (await this.q<T>(sql, params, m))[0];
  }

  /** Column names come from our own code, never from a request; values are always bound. */
  async insert<T = Row>(table: string, data: Row, m?: EntityManager, suffix = ''): Promise<T> {
    const keys = Object.keys(data).filter((k) => data[k] !== undefined);
    const sql = `INSERT INTO ${table} (${keys.map(snake).join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) ${suffix} RETURNING *`;
    return (await this.q<T>(sql, keys.map((k) => data[k]), m))[0];
  }

  /** Updates one row of a shop. `data` must be a validated DTO. */
  async update<T = Row>(table: string, businessId: string, id: string, data: Row, m?: EntityManager): Promise<T | undefined> {
    const keys = Object.keys(data).filter((k) => data[k] !== undefined);
    const sets = [...keys.map((k, i) => `${snake(k)}=$${i + 3}`), 'updated_at=now()'];
    return this.one<T>(`UPDATE ${table} SET ${sets.join(',')} WHERE business_id=$1 AND id=$2 RETURNING *`, [businessId, id, ...keys.map((k) => data[k])], m);
  }
}
