import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import { generateRequestDetails } from 'web-push';
import { webUrl } from './common/settings';
import { Db, Row } from './common/db';
import { KhataLogin } from './login';
import { ShopRole, allowed } from './access';

interface Message { title: string; body: string | null; link: string | null; shop: string }
interface Account { project_id: string; client_email: string; private_key: string; token_uri: string }

/**
 * Sends a notification to phones and browsers. Both ways are free:
 * the website uses the browser's own push with a key pair we make ourselves (VAPID), the app uses Firebase Cloud Messaging.
 * Without their settings nothing is sent, and notifications still show inside the website and app.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  private token?: { value: string; until: number };
  constructor(private readonly db: Db, private readonly config: ConfigService, private readonly identity: KhataLogin) {}
  private env(k: string) { return this.config.get<string>(k)?.trim() || undefined; }
  private account(): Account | null {
    try { return JSON.parse(this.env('KHATA_FIREBASE_SERVICE_ACCOUNT') ?? 'null'); } catch { this.logger.error('KHATA_FIREBASE_SERVICE_ACCOUNT is not valid JSON'); return null; }
  }

  /** To everyone in the shop who may see it, on every device where they are still signed in. */
  async send(notificationId: string) {
    const n = await this.db.one(`SELECT * FROM khata.notifications WHERE id=$1`, [notificationId]);
    if (!n) return;
    const team = await this.db.q<{ userId: string; role: ShopRole; permissions: string[] | null }>(`SELECT m.user_id, m.role, r.permissions FROM khata.members m LEFT JOIN khata.roles r ON r.id=m.role_id WHERE m.business_id=$1 AND m.user_id IS NOT NULL`, [n.businessId]);
    const people = team.filter((t) => (n.userId ? t.userId === n.userId : (allowed(t.role, t.permissions) as string[]).includes(n.permission))).map((t) => t.userId);
    await this.toPeople(people, { title: n.title, body: n.body, link: n.link, shop: n.businessId });
  }
  /** Tells Askus support that a shop wrote. */
  async ticket(messageId: string) {
    const x = await this.db.one(`SELECT x.text, t.id, t.ticket_no, t.subject, t.business_id, b.name FROM khata.ticket_messages x JOIN khata.tickets t ON t.id=x.ticket_id JOIN khata.businesses b ON b.id=t.business_id WHERE x.id=$1`, [messageId]);
    if (x) await this.toPeople(await this.identity.supportIds(), { title: `${x.name}: ${x.subject}`, body: x.text.slice(0, 200), link: `/support?id=${x.id}`, shop: x.businessId });
  }
  async toPeople(userIds: string[], msg: Message) {
    if (!userIds.length) return;
    const devices = await this.db.q(`SELECT d.* FROM identity.push_devices d WHERE d.user_id=ANY($1) AND EXISTS (SELECT 1 FROM identity.sessions s WHERE s.family_id=d.family_id AND s.revoked_at IS NULL AND s.expires_at > now())`, [userIds]);
    const gone: string[] = [];
    await Promise.all(devices.map(async (d) => {
      try { if ((await (d.kind === 'WEB' ? this.web(d, msg) : this.app(d, msg))) === 'gone') gone.push(d.id); }
      // Best effort: the same news is waiting inside the app, so a failed push is not tried again.
      catch (e) { this.logger.warn(`A ${d.kind === 'WEB' ? 'browser' : 'phone'} could not be reached: ${(e as Error).name}`); }
    }));
    if (gone.length) await this.db.q(`DELETE FROM identity.push_devices WHERE id=ANY($1)`, [gone]);
  }

  private async web(d: Row, msg: Message) {
    const [publicKey, privateKey] = [this.env('KHATA_VAPID_PUBLIC_KEY'), this.env('KHATA_VAPID_PRIVATE_KEY')];
    if (!publicKey || !privateKey) return;
    // Encrypted for that one browser: the push service in between cannot read it.
    const r = generateRequestDetails({ endpoint: d.token, keys: d.keys }, JSON.stringify(msg), { TTL: 86_400, vapidDetails: { subject: webUrl().startsWith('https:') ? webUrl() : 'https://khata.example', publicKey, privateKey } });
    const res = await fetch(r.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: r.headers as Record<string, string>, body: new Uint8Array(r.body!) });
    if (res.status === 404 || res.status === 410) return 'gone';
    if (!res.ok) this.logger.warn(`Browser push answered ${res.status}`);
  }
  private async app(d: Row, msg: Message) {
    const a = this.account();
    if (!a) return;
    const res = await fetch(`${this.env('KHATA_FCM_API_URL') ?? 'https://fcm.googleapis.com/v1'}/projects/${a.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${await this.accessToken(a)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token: d.token, notification: { title: msg.title, ...(msg.body ? { body: msg.body } : {}) }, data: { link: msg.link ?? '', shop: msg.shop }, android: { priority: 'HIGH' } } }),
    });
    if (res.ok) return;
    const body = JSON.stringify(await res.json().catch(() => ({})));
    if (res.status === 404 || body.includes('UNREGISTERED')) return 'gone';
    this.logger.warn(`Firebase answered ${res.status}`);
  }
  /** Google gives an hour-long token for a short note signed with the service account's key. */
  private async accessToken(a: Account) {
    if (this.token && this.token.until > Date.now()) return this.token.value;
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const body = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: a.token_uri, iat: now, exp: now + 3600 })}`;
    const assertion = `${body}.${createSign('RSA-SHA256').update(body).sign(a.private_key, 'base64url')}`;
    const res = await fetch(a.token_uri, { method: 'POST', signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
    const t = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!t.access_token) throw new Error(`Google refused the service account (${res.status})`);
    this.token = { value: t.access_token, until: Date.now() + ((t.expires_in ?? 3600) - 120) * 1000 };
    return this.token.value;
  }
}
