import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthUser } from '../common/access';
import { Role } from '../common/roles';
import { User } from '../identity/identity.entities';
import { LeadsNotifyService } from './leads-notify.service';
import { TicketsService } from './tickets.service';

const nameOf = (u: User) => u.fullName ?? u.email ?? u.mobile ?? 'Admin';

/** Escalating a work item: it becomes Critical, the reason is kept on it, and whoever is above this person is told. */
@Injectable()
export class EscalationService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly tickets: TicketsService,
    private readonly notify: LeadsNotifyService,
  ) {}

  /** The Admin this person reports to, and always the Super Admins. A Super Admin's own escalation goes to whoever does the work. */
  async above(user: AuthUser, assignedToId: string | null): Promise<User[]> {
    const usable = (list: (User | null)[]) => list.filter((u): u is User => !!u?.isActive && u.id !== user.id);
    if (user.roles.includes(Role.SuperAdmin)) return usable([assignedToId ? await this.users.findOneBy({ id: assignedToId }) : null]);
    const me = await this.users.findOneBy({ id: user.id });
    const admin = usable([me?.reportingAdminId ? await this.users.findOneBy({ id: me.reportingAdminId }) : null]);
    const supers = usable(await this.users.createQueryBuilder('u').where(`u.isActive = true AND u.roles ~ '(^|,)SUPER_ADMIN(,|$)'`).getMany());
    return [...admin, ...supers.filter((s) => !admin.some((a) => a.id === s.id))];
  }

  async escalate(id: string, reason: string, user: AuthUser) {
    const t = await this.tickets.escalate(id, reason, user);
    const site = process.env.SOLUTIONS_WEB_URL?.replace(/\/$/, '');
    const text = [
      `${user.name} escalated ${t.ticketNumber}: ${reason}`,
      [t.ticketType, t.customerName, t.vehicleRegNo, t.assignedToName && `assigned to ${t.assignedToName}`].filter(Boolean).join(', '),
      site ? `${site}/tickets/${t.id}` : '',
    ].filter(Boolean).join('\n');
    const told: string[] = [];
    const missed: string[] = [];
    for (const u of await this.above(user, t.assignedToId)) {
      const ok = await this.notify.tellStaff({ email: u.email, phone: u.mobile }, `Escalated: ${t.ticketNumber}`, text);
      (ok ? told : missed).push(nameOf(u));
    }
    return { told, missed };
  }
}
