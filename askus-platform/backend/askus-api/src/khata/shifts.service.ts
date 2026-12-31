import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row } from './common/db';
import { addDays, niceDay, todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, isUnique } from './core.service';
import { ClockDto, ShiftDto, ShiftPlanDto, WorkTimesDto } from './dto';

/** Minutes after the start of a shift that still count as on time. */
const GRACE = 10;
const LATE = `w.in_at > ((w.day_date + s.starts_at) AT TIME ZONE 'Asia/Kolkata') + interval '${GRACE} minutes'`;
const clock = (t: Date | string) => new Date(t).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

/** Who works when, and when they came and left. Salary still follows attendance; hours are for the owner to look at. */
@Injectable()
export class ShiftsService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  list(c: Ctx) {
    return this.db.q(`SELECT id, name, to_char(starts_at,'HH24:MI') AS starts_at, to_char(ends_at,'HH24:MI') AS ends_at FROM khata.shifts WHERE business_id=$1 AND archived_at IS NULL ORDER BY khata.shifts.starts_at, lower(name)`, [c.bid]);
  }
  async save(c: Ctx, d: ShiftDto, id?: string) {
    if (d.startsAt === d.endsAt) throw new BadRequestException('The shift must end at another time than it starts');
    try {
      const s = id ? await this.db.update('khata.shifts', c.bid, id, d) : await this.db.insert('khata.shifts', { ...d, businessId: c.bid });
      if (!s) throw new NotFoundException('Shift not found');
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('There is already a shift with this name');
      throw e;
    }
    await this.core.log(c, 'shift.save', `Saved shift ${d.name}, ${d.startsAt} to ${d.endsAt}`);
    return this.list(c);
  }
  /** Days already planned keep showing it. */
  async remove(c: Ctx, id: string) {
    const s = await this.db.one(`UPDATE khata.shifts SET archived_at=now() WHERE business_id=$1 AND id=$2 AND archived_at IS NULL RETURNING name`, [c.bid, id]);
    if (!s) throw new NotFoundException('Shift not found');
    await this.core.log(c, 'shift.remove', `Removed shift ${s.name}`);
    return this.list(c);
  }

  /** Seven days for everyone. */
  async week(c: Ctx, from = todayIST()): Promise<Row> {
    const [shifts, people, days] = await Promise.all([
      this.list(c),
      this.db.q(`SELECT id, name FROM khata.employees WHERE business_id=$1 AND archived_at IS NULL ORDER BY lower(name)`, [c.bid]),
      this.db.q(`SELECT w.employee_id, w.day_date, w.shift_id, s.name AS shift_name, w.in_at, w.out_at, COALESCE(${LATE}, false) AS late FROM khata.work_days w LEFT JOIN khata.shifts s ON s.id=w.shift_id WHERE w.business_id=$1 AND w.day_date BETWEEN $2 AND $3`, [c.bid, from, addDays(from, 6)]),
    ]);
    return { from, today: todayIST(), shifts, people: people.map((p) => ({ ...p, days: days.filter((d) => d.employeeId === p.id).map(({ employeeId: _, ...d }) => d) })) };
  }
  private async known(c: Ctx, ids: string[], shiftIds: string[] = []) {
    const [people, shifts] = await Promise.all([this.db.q(`SELECT id, name FROM khata.employees WHERE business_id=$1 AND id=ANY($2) AND archived_at IS NULL`, [c.bid, ids]), this.db.q(`SELECT id FROM khata.shifts WHERE business_id=$1 AND id=ANY($2)`, [c.bid, shiftIds])]);
    if (people.length !== new Set(ids).size) throw new NotFoundException('Staff member not found');
    if (shifts.length !== new Set(shiftIds).size) throw new BadRequestException('Choose a shift');
    return people;
  }
  async plan(c: Ctx, d: ShiftPlanDto, from?: string) {
    await this.known(c, d.cells.map((x) => x.employeeId), d.cells.flatMap((x) => x.shiftId ?? []));
    await this.db.tx(async (m) => {
      for (const x of d.cells) await this.db.q(`INSERT INTO khata.work_days (business_id, employee_id, day_date, shift_id, updated_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (employee_id, day_date) DO UPDATE SET shift_id=$4, updated_by=$5, updated_at=now()`, [c.bid, x.employeeId, x.dayDate, x.shiftId ?? null, c.uid], m);
      await this.core.log(c, 'shift.plan', `Planned ${d.cells.length} ${d.cells.length === 1 ? 'shift' : 'shifts'}`, m);
    });
    return this.week(c, from);
  }

  /** Coming in also marks the person present, unless the day is marked already. */
  async clock(c: Ctx, d: ClockDto) {
    const [p] = await this.known(c, [d.employeeId]), day = todayIST();
    await this.db.tx(async (m) => {
      if (d.what === 'IN') {
        const w = await this.db.one(`INSERT INTO khata.work_days AS w (business_id, employee_id, day_date, in_at, updated_by) VALUES ($1,$2,$3,now(),$4) ON CONFLICT (employee_id, day_date) DO UPDATE SET in_at=now(), updated_by=$4, updated_at=now() WHERE w.in_at IS NULL RETURNING in_at`, [c.bid, d.employeeId, day, c.uid], m);
        if (!w) throw new BadRequestException(`${p.name} already came in today`);
        await this.db.q(`INSERT INTO khata.attendance (business_id, employee_id, day_date, status, marked_by) VALUES ($1,$2,$3,'PRESENT',$4) ON CONFLICT (employee_id, day_date) DO NOTHING`, [c.bid, d.employeeId, day, c.uid], m);
        await this.core.log(c, 'shift.in', `${p.name} came in at ${clock(w.inAt)}`, m);
      } else {
        // A night shift ends on the day after it began.
        const w = await this.db.one(`UPDATE khata.work_days SET out_at=now(), updated_by=$3, updated_at=now() WHERE business_id=$1 AND employee_id=$2 AND out_at IS NULL AND in_at > now()-interval '18 hours' RETURNING out_at`, [c.bid, d.employeeId, c.uid], m);
        if (!w) throw new BadRequestException(`${p.name} has not come in today`);
        await this.core.log(c, 'shift.out', `${p.name} left at ${clock(w.outAt)}`, m);
      }
    });
    return this.week(c, day);
  }
  async times(c: Ctx, d: WorkTimesDto, from?: string) {
    const [p] = await this.known(c, [d.employeeId]);
    if (d.out && !d.in) throw new BadRequestException('Add the time they came in too');
    if (d.in && d.in === d.out) throw new BadRequestException('Both times are the same');
    const at = (day: string, t: string) => new Date(`${day}T${t}:00+05:30`);
    const inAt = d.in ? at(d.dayDate, d.in) : null, outAt = d.out ? at(d.out < d.in! ? addDays(d.dayDate, 1) : d.dayDate, d.out) : null;
    if ((outAt ?? inAt ?? 0) > new Date()) throw new BadRequestException('That time has not come yet');
    await this.db.tx(async (m) => {
      await this.db.q(`INSERT INTO khata.work_days (business_id, employee_id, day_date, in_at, out_at, updated_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (employee_id, day_date) DO UPDATE SET in_at=$4, out_at=$5, updated_by=$6, updated_at=now()`, [c.bid, d.employeeId, d.dayDate, inAt, outAt, c.uid], m);
      await this.core.log(c, 'shift.times', `Times of ${p.name} on ${niceDay(d.dayDate)}: ${d.in ?? 'none'}${d.out ? ` to ${d.out}` : ''}`, m);
    });
    return this.week(c, from ?? d.dayDate);
  }
  async hours(c: Ctx, from: string, to: string) {
    const rows = await this.db.q(`SELECT e.name, count(w.in_at) AS day_count, COALESCE(round(sum(extract(epoch FROM w.out_at-w.in_at))/36)*10,0)::bigint AS hours_milli, count(*) FILTER (WHERE ${LATE}) AS late_count, count(*) FILTER (WHERE w.in_at IS NOT NULL AND w.out_at IS NULL) AS open_count
      FROM khata.employees e JOIN khata.work_days w ON w.employee_id=e.id LEFT JOIN khata.shifts s ON s.id=w.shift_id WHERE e.business_id=$1 AND w.day_date BETWEEN $2 AND $3 GROUP BY e.id, e.name HAVING count(w.in_at)>0 ORDER BY lower(e.name)`, [c.bid, from, to]);
    return rows.map((r) => ({ name: r.name, days: String(r.dayCount), hoursMilli: r.hoursMilli, late: String(r.lateCount), open: String(r.openCount) }));
  }
}
