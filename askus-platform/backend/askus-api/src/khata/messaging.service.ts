import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { Db } from './common/db';

export class SendError extends Error {
  constructor(message: string, readonly retry: boolean) { super(message); }
}
/** True only when the message was signed with our secret. */
export function signed(raw: Buffer | undefined, secret: string | undefined, given: string | undefined) {
  if (!raw || !secret || !given) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
  const got = Buffer.from(given.replace(/^sha256=/, ''));
  return want.length === got.length && timingSafeEqual(want, got);
}
const RANK: Record<string, number> = { SENT: 1, DELIVERED: 2, READ: 3 };

/**
 * Sends automatic reminders through WhatsApp's official Cloud API. It needs a business account and an approved template with
 * three values in the text (name, amount, shop) and a button whose link ends with one value (the statement token).
 * Without them nothing is sent: reminders wait for the shopkeeper to send from their own phone.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger('Messaging');
  constructor(private readonly db: Db, private readonly config: ConfigService) {}
  private env(k: string) { return this.config.get<string>(k)?.trim() || undefined; }
  ready() { return !!(this.env('WHATSAPP_TOKEN') && this.env('WHATSAPP_PHONE_ID') && this.env('KHATA_WHATSAPP_REMINDER_TEMPLATE')); }

  async sendReminder(to: string, values: string[], token: string): Promise<string> {
    const text = (v: string) => ({ type: 'text', text: v });
    const res = await fetch(`${this.env('KHATA_WHATSAPP_API_URL') ?? 'https://graph.facebook.com/v20.0'}/${this.env('WHATSAPP_PHONE_ID')}/messages`, {
      method: 'POST', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${this.env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp', to: to.slice(1), type: 'template',
        template: { name: this.env('KHATA_WHATSAPP_REMINDER_TEMPLATE'), language: { code: this.env('KHATA_WHATSAPP_REMINDER_LANG') ?? 'en' }, components: [{ type: 'body', parameters: values.map(text) }, { type: 'button', sub_type: 'url', index: '0', parameters: [text(token)] }] },
      }),
    }).catch(() => { throw new SendError('WhatsApp could not be reached', true); });
    const body = (await res.json().catch(() => ({}))) as { messages?: { id: string }[] };
    if (res.ok && body.messages?.[0]?.id) return body.messages[0].id;
    throw new SendError(`WhatsApp refused the message (${res.status})`, res.status >= 500 || res.status === 429);
  }

  verifyHook(q: Record<string, string>) {
    const want = this.env('KHATA_WHATSAPP_VERIFY_TOKEN');
    return want && q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === want ? q['hub.challenge'] : null;
  }
  isFromWhatsapp(raw?: Buffer, signature?: string) { return signed(raw, this.env('KHATA_WHATSAPP_APP_SECRET'), signature); }
  /** Delivery news. It can arrive late or out of order, so a message only ever moves forward. */
  async statuses(body: unknown) {
    const entries = (body as { entry?: { changes?: { value?: { statuses?: { id?: string; status?: string; errors?: { title?: string }[] }[] } }[] }[] })?.entry ?? [];
    for (const s of entries.flatMap((e) => e.changes ?? []).flatMap((ch) => ch.value?.statuses ?? [])) {
      const status = String(s.status ?? '').toUpperCase();
      if (!s.id) continue;
      if (status === 'FAILED') await this.db.q(`UPDATE khata.reminders SET status='FAILED', error=$2, updated_at=now() WHERE provider_id=$1 AND status='SENT'`, [s.id, (s.errors?.[0]?.title ?? 'Not delivered').slice(0, 200)]);
      else if (RANK[status]) await this.db.q(`UPDATE khata.reminders SET status=$2, updated_at=now() WHERE provider_id=$1 AND status=ANY($3)`, [s.id, status, Object.keys(RANK).filter((k) => RANK[k] < RANK[status])]);
    }
  }
}
