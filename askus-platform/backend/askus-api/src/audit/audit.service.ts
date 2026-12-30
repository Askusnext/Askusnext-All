import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { ActivityService } from '../activity/activity.service';
import { User } from '../identity/identity.entities';
import { AuditLog } from './audit-log.entity';

/** Changes to staff accounts, in words, for the Activity screen. */
const STAFF_ACTIONS: Record<string, string> = {
  'staff.create': 'Created the account of', 'staff.request': 'Asked for approval of a new account for', 'staff.approve': 'Approved the account of', 'staff.reject': 'Rejected the account of',
  'staff.access_request': 'Asked for staff access:', 'staff.permissions': 'Changed the permissions of', 'staff.update': 'Changed the account of', 'staff.deactivate': 'Deactivated the account of',
  'staff.aadhaar.view': 'Opened the Aadhaar of', 'staff.pan.view': 'Opened the PAN card of', 'staff.pan.update': 'Changed the PAN card of', 'staff.pan.delete': 'Deleted the PAN card of',
  'admin.set_roles': 'Changed the roles of',
};

type AuditEntry = { actorId?: string; action: string; resource?: string; metadata?: Record<string, unknown> };

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly logs: Repository<AuditLog>, private readonly activity: ActivityService) {}

  async log(entry: AuditEntry) {
    const saved = await this.save(entry);
    // No screen reads the audit log, so changes to staff accounts also go to Activity, where the Super Admin sees them.
    // Never stops the real work: ActivityService.log does not throw, and a failed name lookup only loses this line.
    if (STAFF_ACTIONS[entry.action]) await this.tellActivity(entry).catch(() => undefined);
    return saved;
  }

  private async tellActivity({ actorId, action, resource, metadata }: AuditEntry) {
    const subjectId = resource?.replace('user:', '');
    const people = await this.logs.manager.getRepository(User).find({ where: { id: In([actorId, subjectId].filter(Boolean) as string[]) } });
    const nameOf = (u?: User) => u?.fullName ?? u?.email ?? u?.mobile ?? 'User';
    const actor = people.find((u) => u.id === actorId);
    const subject = nameOf(people.find((u) => u.id === subjectId));
    const values = Object.entries(metadata ?? {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') || 'none' : String(v)}`).join('; ');
    await this.activity.log(actor ? { id: actor.id, name: nameOf(actor), roles: actor.roles } : null, {
      // Without the entity id: the whole team can open the trail of one item, and this is for admins.
      module: 'system', action, entityType: 'user', entityLabel: subject, summary: `${STAFF_ACTIONS[action]} ${subject}${values ? ` (${values})` : ''}`,
    });
  }

  private save(entry: AuditEntry) {
    return this.logs.save(
      this.logs.create({
        actorId: entry.actorId ?? null,
        action: entry.action,
        resource: entry.resource ?? null,
        metadata: entry.metadata ?? null,
      }),
    );
  }

  recent(limit = 100) {
    return this.logs.find({ order: { createdAt: 'DESC' }, take: limit });
  }
}
