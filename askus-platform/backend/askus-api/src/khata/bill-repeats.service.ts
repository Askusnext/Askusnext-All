import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { Queue } from './common/queue';
import { addDays, monthDay, niceDay, rupees, todayIST } from './common/util';
import { Ctx, allowed } from './access';
import { BillsService } from './bills.service';
import { CoreService } from './core.service';
import { BillDto, BillRepeatDto, BillRepeatPatch, DueOnDto } from './dto';

/** Sale bills that come back every month: milk, tuition, rent, a yearly contract paid monthly. */
@Injectable()
export class BillRepeatsService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly bills: BillsService, private readonly queue: Queue) {}

  async list(c: Ctx) {
    const rows = await this.db.q(`SELECT r.id, r.party_id, p.name AS party_name, r.bill, r.total_paise, r.month_day, r.next_on, r.pay_within, r.auto, r.problem, r.last_bill_id, b.number AS last_number, b.bill_date AS last_date
      FROM khata.bill_repeats r JOIN khata.parties p ON p.id=r.party_id LEFT JOIN khata.bills b ON b.id=r.last_bill_id WHERE r.business_id=$1 AND r.ended_at IS NULL ORDER BY r.next_on, lower(p.name)`, [c.bid]);
    return { today: todayIST(), rows: rows.map(({ bill, ...r }) => ({ ...r, monthDay: Number(r.monthDay), payWithin: r.payWithin === null ? null : Number(r.payWithin), items: bill.lines.map((l: Row) => ({ name: l.name, qtyMilli: l.qtyMilli, unit: l.unit })) })) };
  }

  /** What to write each month, taken from a bill the shop already made. */
  private async copy(c: Ctx, billId: string) {
    const b = await this.bills.bill(c, billId);
    if (b.type !== 'SALE' || b.cancelledAt) throw new BadRequestException('Only a sale bill can come back every month');
    if (!b.partyId) throw new BadRequestException('Choose a customer on the bill first. A bill without a name cannot repeat.');
    const bill = {
      stateCode: b.stateCode, locationId: b.locationId, notes: b.notes,
      // Batches change from month to month, so the ones that expire first are taken again each time.
      lines: b.lines.map((l: Row) => ({ itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, qtyMilli: l.qtyMilli, pricePaise: l.pricePaise, discountPaise: l.discountPaise, taxInclusive: l.taxInclusive, gstBps: l.gstBps })),
    };
    const { reason, totalPaise } = await this.bills.check(c, this.dto({ partyId: b.partyId, bill }, todayIST(), null));
    if (reason) throw new ForbiddenException(reason);
    if (!totalPaise) throw new BadRequestException('A bill of nothing cannot repeat');
    return { partyId: b.partyId, bill, totalPaise };
  }
  private dto(r: Row, billDate: string, payWithin: number | null): BillDto {
    return { ...r.bill, type: 'SALE', partyId: r.partyId, billDate, dueDate: payWithin === null ? null : addDays(billDate, payWithin), paidPaise: 0 } as BillDto;
  }
  async add(c: Ctx, d: BillRepeatDto) {
    if (d.nextOn < todayIST()) throw new BadRequestException('Choose today or a later day');
    if ((await this.db.one(`SELECT count(*) AS n_count FROM khata.bill_repeats WHERE business_id=$1 AND ended_at IS NULL`, [c.bid]))!.nCount >= 500) throw new BadRequestException('You can have up to 500 monthly bills');
    const what = await this.copy(c, d.billId);
    await this.db.insert('khata.bill_repeats', { businessId: c.bid, ...what, monthDay: Number(d.nextOn.slice(8)), nextOn: d.nextOn, payWithin: d.payWithin, auto: d.auto, createdBy: c.uid });
    await this.core.log(c, 'monthly.save', `Monthly bill of ${rupees(what.totalPaise)} from ${niceDay(d.nextOn)}`);
    return this.list(c);
  }
  async change(c: Ctx, id: string, { billId, ...d }: BillRepeatPatch) {
    const old = await this.db.one(`SELECT next_on, month_day, party_id FROM khata.bill_repeats WHERE business_id=$1 AND id=$2 AND ended_at IS NULL`, [c.bid, id]);
    if (!old) throw new NotFoundException('This monthly bill was removed');
    const same = !d.nextOn || d.nextOn === old.nextOn;
    if (!same && d.nextOn! < todayIST()) throw new BadRequestException('Choose today or a later day');
    const what = billId ? await this.copy(c, billId) : {};
    // The 31st stays the last day of each month, even after February.
    await this.db.update('khata.bill_repeats', c.bid, id, { ...d, ...what, monthDay: same ? undefined : Number(d.nextOn!.slice(8)), problem: null });
    await this.core.log(c, 'monthly.save', 'Changed a monthly bill');
    return this.list(c);
  }
  async end(c: Ctx, id: string) {
    const r = await this.db.one(`UPDATE khata.bill_repeats r SET ended_at=now(), updated_at=now() FROM khata.parties p WHERE r.business_id=$1 AND r.id=$2 AND r.ended_at IS NULL AND p.id=r.party_id RETURNING p.name`, [c.bid, id]);
    if (!r) throw new NotFoundException('This monthly bill was removed');
    await this.core.log(c, 'monthly.end', `Stopped the monthly bill of ${r.name}`);
    return this.list(c);
  }

  /** Makes the bill that is due and moves on to next month. The same due date is only ever done once. */
  private async done(c: Ctx, id: string, dueOn: string, make: boolean, m: EntityManager): Promise<(Row & { billId: string | null }) | null> {
    const r = await this.db.one(`SELECT r.*, p.name AS party_name FROM khata.bill_repeats r JOIN khata.parties p ON p.id=r.party_id WHERE r.business_id=$1 AND r.id=$2 AND r.ended_at IS NULL FOR UPDATE OF r`, [c.bid, id], m);
    if (!r) throw new NotFoundException('This monthly bill was removed');
    if (r.nextOn !== dueOn) return null;
    const today = todayIST();
    const billId = make ? await this.bills.writeBill(c, this.dto(r, dueOn < today ? dueOn : today, r.payWithin === null ? null : Number(r.payWithin)), m) : null;
    await this.db.q(`UPDATE khata.bill_repeats SET next_on=$2, last_bill_id=COALESCE($3, last_bill_id), problem=NULL, updated_at=now() WHERE id=$1`, [id, monthDay(r.nextOn, 1, Number(r.monthDay)), billId], m);
    return { ...r, billId };
  }
  async make(c: Ctx, id: string, d: DueOnDto) {
    const r = await this.db.tx((m) => this.done(c, id, d.dueOn, true, m));
    return { billId: r?.billId ?? null, ...(await this.list(c)) };
  }
  async skip(c: Ctx, id: string, d: DueOnDto) {
    await this.db.tx(async (m) => { const r = await this.done(c, id, d.dueOn, false, m); if (r) await this.core.log(c, 'monthly.skip', `Skipped the bill of ${niceDay(d.dueOn)} for ${r.partyName}`, m); });
    return this.list(c);
  }
  /** Makes the ones that make themselves, each on its own date even if the server was off that day, and tells about the others. */
  async makeDue(bid: string, day: string) {
    for (const r of await this.db.q(`SELECT r.id, r.created_by, r.month_day, r.next_on, r.auto, r.problem, r.total_paise, p.name AS party_name FROM khata.bill_repeats r JOIN khata.parties p ON p.id=r.party_id WHERE r.business_id=$1 AND r.ended_at IS NULL AND r.next_on<=$2 ORDER BY r.next_on, r.id`, [bid, day])) {
      if (!r.auto) {
        if (r.nextOn === day) await this.queue.notify(bid, { kind: 'MONTHLY', permission: 'bills', title: `Monthly bill for ${r.partyName} is due today`, body: `${rupees(r.totalPaise)}. Open Monthly bills to make it.`, link: '/app/bills?tab=REPEAT' });
        continue;
      }
      // Someone who may change bills set this up, and it was checked against the shop's limits then.
      const c: Ctx = { bid, uid: r.createdBy, name: '', role: 'OWNER', can: allowed('OWNER'), via: 'Monthly bill' };
      for (let on = r.nextOn as string, n = 0; on <= day && n < 24; on = monthDay(on, 1, Number(r.monthDay)), n++) {
        try {
          await this.db.tx(async (m) => {
            const x = await this.done(c, r.id, on, true, m);
            if (x) await this.queue.notify(bid, { kind: 'MONTHLY', permission: 'bills', title: `Monthly bill made for ${x.partyName}`, body: `${rupees(x.totalPaise)} for ${niceDay(on)}. Open it to send it.`, link: `/app/bills/view?id=${x.billId}` }, m);
          });
        } catch (e) {
          // Too little stock, or the customer is archived. It waits, says why, and is tried again tomorrow.
          if (!(e instanceof HttpException)) throw e;
          const problem = e.message.slice(0, 300);
          await this.db.q(`UPDATE khata.bill_repeats SET problem=$2, updated_at=now() WHERE id=$1`, [r.id, problem]);
          if (problem !== r.problem) await this.queue.notify(bid, { kind: 'MONTHLY', permission: 'bills', title: `Monthly bill for ${r.partyName} was not made`, body: problem, link: '/app/bills?tab=REPEAT' });
          break;
        }
      }
    }
  }
}
