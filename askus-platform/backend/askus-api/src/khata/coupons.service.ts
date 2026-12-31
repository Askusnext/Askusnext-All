import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { niceDay, rupees, todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, isUnique } from './core.service';
import { CouponCheckDto, CouponDto } from './dto';
import { couponOff } from './tax';

/** Who is using a coupon, and on what. `billId` is a bill being changed, which does not count against itself. */
interface Use { totalPaise: number; partyId?: string | null; mobile?: string | null; billId?: string; online?: boolean }

const USED_BY_BILLS = `FROM khata.bills b WHERE b.coupon_id=k.id AND b.cancelled_at IS NULL`;
const HELD_BY_ORDERS = `FROM khata.store_orders o WHERE o.coupon_id=k.id AND o.bill_id IS NULL AND o.status<>'REJECTED'`;

@Injectable()
export class CouponsService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  list(c: Ctx) {
    return this.db.q(`SELECT k.*, (SELECT count(*) ${USED_BY_BILLS}) + (SELECT count(*) ${HELD_BY_ORDERS}) AS used_count, (SELECT COALESCE(sum(b.coupon_paise),0)::bigint ${USED_BY_BILLS}) AS given_paise
      FROM khata.coupons k WHERE k.business_id=$1 ORDER BY k.active DESC, k.created_at DESC LIMIT 500`, [c.bid]);
  }
  async save(c: Ctx, d: CouponDto, id?: string) {
    if (!d.percentBps === !d.amountPaise) throw new BadRequestException('Enter either a percentage or an amount');
    if (d.startsOn && d.endsOn && d.endsOn < d.startsOn) throw new BadRequestException('The last day is before the first day');
    // Everything the form did not fill in is cleared, so a saved coupon is exactly what the form shows.
    const row = { code: d.code, percentBps: d.percentBps ?? null, amountPaise: d.amountPaise ?? null, maxPaise: d.percentBps ? d.maxPaise ?? null : null, minBillPaise: d.minBillPaise ?? 0, startsOn: d.startsOn ?? null, endsOn: d.endsOn ?? null, maxUses: d.maxUses ?? null, perCustomerUses: d.perCustomerUses ?? null, online: d.online ?? false, active: d.active ?? true };
    try {
      const k = id ? await this.db.update('khata.coupons', c.bid, id, row) : await this.db.insert('khata.coupons', { ...row, businessId: c.bid, createdBy: c.uid });
      if (!k) throw new NotFoundException('Coupon not found');
      await this.core.log(c, 'coupon.save', `${id ? 'Changed' : 'Added'} coupon ${d.code}${row.active ? '' : ', stopped'}`);
      return k;
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('There is already a coupon with this code');
      throw e;
    }
  }

  /** Checks every rule of a coupon and says what it takes off. With a transaction the coupon is locked, so its last use cannot be given twice. */
  async use(bid: string, code: string, u: Use, m?: EntityManager): Promise<{ id: string; code: string; offPaise: number }> {
    if (m) await this.db.q(`SELECT id FROM khata.coupons WHERE business_id=$1 AND code=$2 FOR UPDATE`, [bid, code], m);
    const k = await this.db.one(`SELECT k.*, (SELECT count(*) ${USED_BY_BILLS} AND b.id IS DISTINCT FROM $3) + (SELECT count(*) ${HELD_BY_ORDERS}) AS used_count,
        (SELECT count(*) ${USED_BY_BILLS} AND b.id IS DISTINCT FROM $3 AND b.party_id IN (SELECT p.id FROM khata.parties p WHERE p.business_id=$1 AND (p.id=$4 OR p.mobile=$5))) + (SELECT count(*) ${HELD_BY_ORDERS} AND o.mobile=$5) AS mine_count,
        EXISTS (SELECT 1 FROM khata.bills b WHERE b.id=$3 AND b.coupon_id=k.id) AS already
      FROM khata.coupons k WHERE k.business_id=$1 AND k.code=$2`, [bid, code, u.billId ?? null, u.partyId ?? null, u.mobile ?? null], m);
    if (!k || (u.online && !k.online)) throw new BadRequestException(`There is no coupon ${code}`);
    const day = todayIST();
    // A bill that already has the coupon keeps it when the bill is changed later.
    if (!k.already) {
      if (!k.active) throw new BadRequestException(`The coupon ${code} has been stopped`);
      if (k.startsOn && day < k.startsOn) throw new BadRequestException(`The coupon ${code} starts on ${niceDay(k.startsOn)}`);
      if (k.endsOn && day > k.endsOn) throw new BadRequestException(`The coupon ${code} ended on ${niceDay(k.endsOn)}`);
      if (k.maxUses && k.usedCount >= k.maxUses) throw new BadRequestException(`The coupon ${code} has been used up`);
      if (k.perCustomerUses && !u.partyId && !u.mobile) throw new BadRequestException(`Choose the customer first: the coupon ${code} has a limit for each customer`);
      if (k.perCustomerUses && k.mineCount >= k.perCustomerUses) throw new BadRequestException(`This customer has already used the coupon ${code}`);
    }
    if (u.totalPaise < k.minBillPaise) throw new BadRequestException(`The coupon ${code} needs a bill of at least ${rupees(k.minBillPaise)}`);
    return { id: k.id, code, offPaise: couponOff(k as never, u.totalPaise) };
  }
  /** What the bill form asks before it shows the coupon. The rule comes back too, so the total stays right while lines change. */
  async check(c: Ctx, d: CouponCheckDto) {
    const mobile = d.partyId ? (await this.core.party(c, d.partyId)).mobile : null;
    const { id, code, offPaise } = await this.use(c.bid, d.code, { ...d, mobile });
    const k = (await this.db.one(`SELECT percent_bps, amount_paise, max_paise, min_bill_paise FROM khata.coupons WHERE business_id=$1 AND id=$2`, [c.bid, id])) as Row;
    return { code, offPaise, ...k };
  }
}
