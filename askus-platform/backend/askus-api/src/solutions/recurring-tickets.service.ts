import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import { Role } from '../common/roles';
import { User } from '../identity/identity.entities';
import { CounterService } from './counter.service';
import { dueMonth, monthLabel, RECURRING_TASKS, recurringKey, type RecurringTask } from './recurring-tickets';
import { Ticket } from './solutions.entities';
import { TicketHistory } from './ticketing.entities';

const istDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const STAFF = [Role.SuperAdmin, Role.Admin, Role.Employee, Role.Agent];

/**
 * Opens the monthly General tickets in RECURRING_TASKS: one on the 1st of each month, assigned to the named person.
 * It checks every hour, so a server that was down on the 1st still opens it later that month. The ticket carries a key
 * (task and month) under a unique index, so running it again, or from several servers, never duplicates.
 */
@Injectable()
export class RecurringTicketsService implements OnModuleInit {
  private readonly logger = new Logger('RecurringTickets');

  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly counter: CounterService,
  ) {}

  onModuleInit() {
    const run = () => this.openDue().then((r) => r.length && this.logger.log(`Opened ${r.join(', ')}`)).catch((e) => this.logger.warn(`Recurring pass failed: ${e instanceof Error ? e.message : e}`));
    setTimeout(run, 150_000).unref();
    setInterval(run, 60 * 60_000).unref();
  }

  /** The one active staff account whose first name matches; none or several means nobody is guessed. */
  private async assignee(task: RecurringTask) {
    const found = await this.users.find({ where: [{ firstName: ILike(task.assigneeFirstName) }, { fullName: ILike(`${task.assigneeFirstName}%`) }] });
    const staff = found.filter((u) => u.isActive && u.approvalStatus === 'APPROVED' && u.roles.some((r) => STAFF.includes(r)));
    if (staff.length !== 1) {
      this.logger.warn(`Cannot open "${task.title}": ${staff.length ? `${staff.length} staff match` : 'no active staff member matches'} "${task.assigneeFirstName}"`);
      return null;
    }
    const u = staff[0];
    return { id: u.id, name: u.fullName ?? u.email ?? u.mobile ?? u.id };
  }

  /** Opens every ticket that is due and not yet open. Returns the ticket numbers made. */
  async openDue(now = new Date()): Promise<string[]> {
    const made: string[] = [];
    for (const task of RECURRING_TASKS) {
      const month = dueMonth(task, istDay(now));
      if (!month) continue;
      const key = recurringKey(task, month);
      const exists = await this.tickets.createQueryBuilder('t').where(`t.generalTicketData ->> 'recurringKey' = :key`, { key }).getExists();
      if (exists) continue;
      const who = await this.assignee(task);
      if (!who) continue;
      const ticketNumber = await this.counter.nextTicketNumber();
      const title = `${task.title}: ${monthLabel(month)}`;
      try {
        await this.tickets.manager.transaction(async (m) => {
          const saved = await m.getRepository(Ticket).save(m.getRepository(Ticket).create({
            ticketNumber, title, status: 'Open', priority: 'Medium', ticketType: 'General',
            assignedToId: who.id, assignedToName: who.name, customerName: '', customerMobile: '', createdById: null,
            internalNotes: task.description,
            generalTicketData: { requestCategory: 'AdminTask', requestTitle: title, requestDescription: task.description, requestedBy: 'System (monthly task)', recurringKey: key },
          }));
          await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
            ticketId: saved.id, changedById: null, changedByName: 'System (monthly task)', fieldChanged: 'created', oldValue: null, newValue: `${ticketNumber} — ${title}`,
          }));
        });
        made.push(ticketNumber);
      } catch (e) {
        // Another server opened it first (the unique key): fine. Anything else is worth knowing.
        if (!/unique|duplicate/i.test(e instanceof Error ? e.message : '')) throw e;
      }
    }
    return made;
  }
}
