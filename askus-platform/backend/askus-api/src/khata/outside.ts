import { BadRequestException, Body, CallHandler, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, HttpCode, Injectable, NestInterceptor, NotFoundException, Param, ParseUUIDPipe, Post, Query, UnauthorizedException, UseGuards, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createHash, randomBytes } from 'crypto';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { Db, Row, shopScope } from './common/db';
import { Ctx, Shop } from './access';
import { BillsService } from './bills.service';
import { CoreService } from './core.service';
import { ApiKeyDto, BillDto, BillPaymentDto, BillQuery, EntryDto, ItemQuery, NewPartyDto, PageQuery, PartyQuery } from './dto';
import { PlansService } from './plans.service';
import { StockService } from './stock.service';

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

/** Keys the owner makes for other software. A key is shown once; only its fingerprint is saved. */
@Injectable()
export class KeysService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly plans: PlansService) {}
  list(c: Ctx) {
    return this.db.q(`SELECT k.id, k.name, k.ending, k.can_write, k.created_at, k.last_used_at, m.name AS by_name FROM khata.api_keys k LEFT JOIN khata.members m ON m.business_id=k.business_id AND m.user_id=k.created_by WHERE k.business_id=$1 AND k.revoked_at IS NULL ORDER BY k.created_at DESC`, [c.bid]);
  }
  async create(c: Ctx, d: ApiKeyDto) {
    const p = await this.plans.plan(c.bid);
    if (!p.api) throw new ForbiddenException(`Connecting other software is not part of the ${p.name} plan`);
    if ((await this.list(c)).length >= 10) throw new BadRequestException('You can have 10 keys. Remove one you no longer use first.');
    // 256 random bits, so a plain fingerprint is enough: there is nothing to guess.
    const key = `khata_${randomBytes(32).toString('base64url')}`;
    await this.db.insert('khata.api_keys', { businessId: c.bid, name: d.name, keyHash: hash(key), ending: key.slice(-4), canWrite: d.canWrite, createdBy: c.uid });
    await this.core.log(c, 'key.create', `Made a key for ${d.name} that can ${d.canWrite ? 'read and add' : 'only read'}`);
    return { key, keys: await this.list(c) };
  }
  async revoke(c: Ctx, id: string) {
    const k = await this.db.one(`UPDATE khata.api_keys SET revoked_at=now() WHERE business_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING name`, [c.bid, id]);
    if (!k) throw new NotFoundException('Key not found');
    await this.core.log(c, 'key.revoke', `Removed the key of ${k.name}`);
    return this.list(c);
  }
}

/** Lets a request in by its key. What it may do is fixed here: read, and with a key for it, add. It can never change, cancel or delete. */
@Injectable()
export class KeyGuard implements CanActivate {
  constructor(private readonly db: Db, private readonly plans: PlansService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { shop: Ctx }>();
    const key = /^Bearer (khata_[A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '')?.[1];
    const k = key && (await this.db.one(`SELECT k.id, k.business_id, k.name, k.can_write, k.created_by, k.last_used_at FROM khata.api_keys k JOIN khata.businesses b ON b.id=k.business_id WHERE k.key_hash=$1 AND k.revoked_at IS NULL AND b.deleted_at IS NULL`, [hash(key)]));
    if (!k) throw new UnauthorizedException('This key is not valid');
    if (req.method !== 'GET' && !k.canWrite) throw new ForbiddenException('This key can only read');
    if (!(await this.plans.plan(k.businessId)).api) throw new ForbiddenException('Connecting other software is not part of this shop\'s plan');
    if (!k.lastUsedAt || Date.now() - new Date(k.lastUsedAt).getTime() > 60_000) await this.db.q(`UPDATE khata.api_keys SET last_used_at=now() WHERE id=$1`, [k.id]);
    // No permissions beyond what any staff member has, so discount and purchase limits apply to it too.
    req.shop = { bid: k.businessId, uid: k.createdBy, name: k.name, role: 'STAFF', can: [], via: k.name };
    return true;
  }
}
@Injectable()
export class KeyScope implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const { bid } = ctx.switchToHttp().getRequest<{ shop: Ctx }>().shop;
    return new Observable((out) => shopScope.run(bid, () => next.handle().subscribe(out)));
  }
}

// Written out field by field, so a new column never reaches other companies by accident.
const pick = (r: Row, keys: string[]) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]));
const party = (p: Row) => pick(p, ['id', 'type', 'name', 'mobile', 'address', 'gstin', 'tags', 'balancePaise', 'dueDate', 'lastEntryAt', 'createdAt', 'updatedAt']);
const entry = (e: Row) => pick(e, ['id', 'kind', 'amountPaise', 'entryDate', 'note', 'balancePaise', 'createdAt']);
const item = (i: Row) => pick(i, ['id', 'name', 'groupName', 'options', 'kind', 'unit', 'sku', 'barcode', 'hsn', 'category', 'salePricePaise', 'taxInclusive', 'gstBps', 'stockMilli', 'updatedAt']);
const bill = (b: Row) => pick(b, ['id', 'type', 'number', 'billDate', 'dueDate', 'partyId', 'partyName', 'partyGstin', 'taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'roundOffPaise', 'totalPaise', 'paidPaise', 'notes', 'createdAt', 'cancelledAt']);
const line = (l: Row) => pick(l, ['itemId', 'name', 'unit', 'hsn', 'qtyMilli', 'pricePaise', 'discountPaise', 'gstBps', 'taxablePaise', 'totalPaise']);
const whole = (b: Row) => ({ ...bill(b), lines: b.lines.map(line), payments: b.payments.map((p: Row) => pick(p, ['id', 'direction', 'mode', 'amountPaise', 'entryDate'])) });
const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('other software') @ApiBearerAuth() @Throttle({ default: { limit: 120, ttl: 60_000 } }) @UseGuards(KeyGuard) @UseInterceptors(KeyScope) @Controller('v1')
export class OutsideController {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly stock: StockService, private readonly bills: BillsService) {}
  @Get('shop') async shop(@Shop() c: Ctx) { return pick((await this.db.one(`SELECT id, name, phone, address, gstin, state_code FROM khata.businesses WHERE id=$1`, [c.bid]))!, ['id', 'name', 'phone', 'address', 'gstin', 'stateCode']); }

  @Get('customers') async parties(@Shop() c: Ctx, @Query() q: PartyQuery) { return { rows: ((await this.core.parties(c, q)) as unknown as { rows: Row[] }).rows.map(party) }; }
  @Post('customers') async addParty(@Shop() c: Ctx, @Body() d: NewPartyDto) { return party(await this.core.createParty(c, d)); }
  @Get('customers/:id') async party(@Shop() c: Ctx, @Id() id: string) { return party(await this.core.party(c, id)); }
  @Get('customers/:id/entries') async entries(@Shop() c: Ctx, @Id() id: string, @Query() q: PageQuery) { await this.core.party(c, id); return { rows: (await this.core.entries(c, id, q)).map(entry) }; }
  @Post('customers/:id/entries') async addEntry(@Shop() c: Ctx, @Id() id: string, @Body() d: EntryDto) { const e = await this.core.addEntry(c, id, d); return { ...entry(e), balancePaise: e.partyBalancePaise ?? null }; }

  @Get('items') async items(@Shop() c: Ctx, @Query() q: ItemQuery) { return { rows: (await this.stock.items(c, { ...q, limit: Math.min(q.limit ?? 100, 500) })).map(item) }; }
  @Get('items/:id') async item(@Shop() c: Ctx, @Id() id: string) { return item(await this.stock.item(c, id)); }

  @Get('bills') async list(@Shop() c: Ctx, @Query() q: BillQuery) { return { rows: (await this.bills.bills(c, q)).rows.map(bill) }; }
  @Post('bills') async addBill(@Shop() c: Ctx, @Body() d: BillDto) { return whole(await this.bills.createBill(c, d)); }
  @Get('bills/:id') async bill(@Shop() c: Ctx, @Id() id: string) { return whole(await this.bills.bill(c, id)); }
  @Post('bills/:id/payments') @HttpCode(200) async pay(@Shop() c: Ctx, @Id() id: string, @Body() d: BillPaymentDto) { return whole(await this.bills.payBill(c, id, d)); }
}
