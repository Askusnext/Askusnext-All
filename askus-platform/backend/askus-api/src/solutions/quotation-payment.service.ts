import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { isPayuTxn, newTxnId, payuAction, payuConfig, payuText, requestHash, responseIsGenuine, verifyPayment, type PayuFields } from './payu';
import type { QuotationComparisonData } from './quotation-comparison';
import { readQuoteToken } from './quotation-link';
import { ActivityService } from '../activity/activity.service';
import { rupees } from '../activity/amount-log';
import { cashfreeFrom } from './cashfree-config';
import { User } from '../identity/identity.entities';
import { addReceipt } from './payment-balance';
import { todayIst } from './renewal-calendar';
import { LeadsNotifyService } from './leads-notify.service';
import { customerReceipt, rowOfLink, staffAlert, statusAfterPayment } from './payment-automation';
import { Ticket } from './solutions.entities';
import { TicketHistory } from './ticketing.entities';
import { logEntry } from './tickets.service';

const CF_API_VERSION = '2023-08-01';
const LINK_ID = /^q-([0-9a-f]{32})-\d{1,2}-[0-9a-f]{6}(-\d)?$/;

interface CashfreeLink {
  link_id: string;
  link_status: 'ACTIVE' | 'PAID' | 'PARTIALLY_PAID' | 'EXPIRED' | 'CANCELLED';
  link_url: string;
  link_amount: number;
  link_amount_paid?: number;
  link_notes?: { insurer?: string };
}

const fromLink = (l: CashfreeLink) => ({ id: l.link_id, amount: Number(l.link_amount_paid ?? l.link_amount), insurer: l.link_notes?.insurer, row: rowOfLink(l.link_id) ?? undefined });

/** The work item a payment link was made for, read from the link's own id; null for any other link. */
export function ticketOfLink(linkId: string): string | null {
  const hex = LINK_ID.exec(linkId)?.[1];
  return hex ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : null;
}

/** Where to send the customer: a page to open (Cashfree) or a form to post (PayU). */
export type PaymentStart = { url: string } | { form: { action: string; fields: Record<string, string> } };

/**
 * Online payment for a quotation, through PayU when its keys are set and otherwise Cashfree. The amount always comes
 * from the saved quotation, and the work item is marked paid only after asking the gateway itself: nothing sent by a
 * browser or a webhook is believed on its own.
 */
@Injectable()
export class QuotationPaymentService {
  private readonly logger = new Logger(QuotationPaymentService.name);

  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    private readonly config: ConfigService,
    // Optional so the payment itself never depends on the messaging being set up.
    @Optional() private readonly notify?: LeadsNotifyService,
    @Optional() @InjectRepository(User) private readonly users?: Repository<User>,
    @Optional() private readonly activity?: ActivityService,
  ) {}

  private async cashfree(path: string, body?: unknown) {
    const cf = cashfreeFrom((k) => this.config.get<string>(k));
    if (!cf) throw new BadRequestException('Online payment is not set up. Please contact Askus.');
    const res = await fetch(`${cf.base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-client-id': cf.appId, 'x-client-secret': cf.secret, 'x-api-version': CF_API_VERSION },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!res) throw new BadRequestException('The payment service did not answer. Please try again.');
    return { status: res.status, data: (await res.json().catch(() => ({}))) as CashfreeLink & { message?: string } };
  }

  private async quoted(token: string) {
    const id = readQuoteToken(this.config.getOrThrow<string>('JWT_SECRET'), token);
    const ticket = id ? await this.tickets.findOne({ where: { id } }) : null;
    if (!ticket) throw new NotFoundException('This link has expired or is not valid. Please ask Askus for a new one.');
    return ticket;
  }

  /** The page to send the customer to, for one insurer of their quotation. */
  async start(token: string, row: number, webOrigin: string, apiBase: string): Promise<PaymentStart> {
    const ticket = await this.quoted(token);
    const quote = (ticket.quotationComparison as unknown as QuotationComparisonData | null)?.rows?.[row];
    // The amount always comes from the saved quotation, never from the request.
    const amount = quote?.payable ?? quote?.policyAmount;
    if (!quote || !amount || amount <= 0) throw new BadRequestException('There is no amount to pay for this company yet.');
    if (ticket.payment?.paymentStatus === 'Paid') throw new BadRequestException('This has already been paid. Thank you.');
    const phone = (ticket.customerMobile || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) throw new BadRequestException('Please contact Askus to pay: your mobile number is not on record.');

    const payu = payuConfig(this.payuEnv());
    if (payu) {
      const fields: PayuFields = {
        key: payu.key,
        txnid: newTxnId(),
        amount: amount.toFixed(2),
        // Said plainly to the gateway and its lenders: what is being paid for.
        productinfo: payuText(`Motor insurance premium ${quote.insurer} ${ticket.ticketNumber}`, 100),
        firstname: payuText(ticket.customerName || 'Customer', 60),
        email: this.config.get<string>('PAYU_RECEIPT_EMAIL')?.trim() || 'contact@askussolutions.in',
        udf1: ticket.id,
        udf2: String(row),
        udf3: payuText(quote.insurer, 60),
      };
      // PayU posts the result here, and the customer's browser comes with it.
      const back = `${apiBase}/public/payments/payu?return=${encodeURIComponent(token)}`;
      return { form: { action: payuAction(payu), fields: { ...fields, phone, surl: back, furl: back, hash: requestHash(fields, payu.salt) } } };
    }

    const base = `q-${ticket.id.replace(/-/g, '')}-${row}-${createHash('sha256').update(`${quote.insurer}|${amount}`).digest('hex').slice(0, 6)}`;
    // Tapping Pay again reuses the same link; a new one is made only once that has expired or been cancelled.
    for (let attempt = 0; attempt < 5; attempt++) {
      const linkId = attempt ? `${base}-${attempt}` : base;
      const found = await this.cashfree(`/links/${linkId}`);
      if (found.status === 200) {
        if (found.data.link_status === 'ACTIVE') return { url: found.data.link_url };
        if (found.data.link_status === 'PAID') {
          await this.record(ticket.id, fromLink(found.data), 'Cashfree');
          throw new BadRequestException('This has already been paid. Thank you.');
        }
        continue;
      }
      if (found.status !== 404) break;
      const made = await this.cashfree('/links', {
        link_id: linkId,
        link_amount: amount,
        link_currency: 'INR',
        link_purpose: `${ticket.ticketNumber} ${quote.insurer}`.slice(0, 100),
        link_notes: { insurer: quote.insurer.slice(0, 60) },
        customer_details: { customer_phone: phone, customer_name: ticket.customerName || 'Customer' },
        link_notify: { send_sms: false, send_email: false },
        link_partial_payments: false,
        link_meta: {
          return_url: `${webOrigin}/q/${token}?paid=${linkId}`,
          ...(apiBase.startsWith('https://') ? { notify_url: `${apiBase}/public/payments/cashfree` } : {}),
        },
      });
      if (made.status < 300 && made.data.link_url) return { url: made.data.link_url };
      this.logger.error(`Cashfree link for ${ticket.ticketNumber}: ${made.status} ${made.data.message ?? ''}`);
      break;
    }
    throw new BadRequestException('Could not start the payment. Please try again, or contact Askus.');
  }

  private payuEnv() {
    const get = (k: string) => this.config.get<string>(k);
    return { PAYU_MERCHANT_KEY: get('PAYU_MERCHANT_KEY'), PAYU_MERCHANT_SALT: get('PAYU_MERCHANT_SALT'), PAYU_ENV: get('PAYU_ENV') };
  }

  /** What the customer is shown on coming back from the gateway. */
  async status(token: string, id: string) {
    const ticket = await this.quoted(token);
    if (isPayuTxn(id)) return this.confirmPayu(id, ticket.id);
    if (ticketOfLink(id) !== ticket.id) throw new NotFoundException('Payment not found.');
    return this.confirm(id);
  }

  /**
   * PayU's result, posted by the customer's browser or by its webhook. The signature shows it came from PayU; whether
   * the money arrived is then asked of PayU. Returns the transaction id so the customer can be sent back to see it.
   */
  async payuResult(body: Record<string, unknown>) {
    const payu = payuConfig(this.payuEnv());
    if (!payu || !responseIsGenuine(body, payu)) return null;
    const txnid = String(body.txnid ?? '');
    const ticketId = String(body.udf1 ?? '');
    if (!isPayuTxn(txnid) || !/^[0-9a-f-]{36}$/.test(ticketId)) return null;
    await this.confirmPayu(txnid, ticketId);
    return txnid;
  }

  private async confirmPayu(txnid: string, ticketId: string) {
    const payu = payuConfig(this.payuEnv());
    const found = payu ? await verifyPayment(payu, txnid) : null;
    // udf1 is the work item this transaction was started for: another item's payment must not count here.
    if (found?.status !== 'success' || found.udf1 !== ticketId) return { paid: false };
    const amount = Number(found.amt);
    if (!(amount > 0)) return { paid: false };
    const row = Number(found.udf2);
    await this.record(ticketId, { id: txnid, amount, insurer: found.udf3, row: Number.isInteger(row) ? row : undefined }, 'PayU');
    return { paid: true, amount, insurer: found.udf3 };
  }

  /** Asks Cashfree about a link and records it if it has been paid. Safe to call any number of times. */
  async confirm(linkId: string) {
    const ticketId = ticketOfLink(linkId);
    if (!ticketId) return { paid: false };
    const found = await this.cashfree(`/links/${linkId}`);
    if (found.status !== 200 || found.data.link_status !== 'PAID') return { paid: false };
    const payment = fromLink(found.data);
    await this.record(ticketId, payment, 'Cashfree');
    return { paid: true, amount: payment.amount, insurer: payment.insurer };
  }

  private async record(ticketId: string, payment: { id: string; amount: number; insurer?: string; row?: number }, gateway: 'Cashfree' | 'PayU') {
    // Locked, so the webhook and the returning customer cannot both write the same payment.
    const outcome = await this.tickets.manager.transaction(async (m) => {
      const ticket = await m.getRepository(Ticket).findOne({ where: { id: ticketId }, lock: { mode: 'pessimistic_write' } });
      if (!ticket || ticket.activityLog?.some((a) => a.action?.includes(payment.id))) return null;
      const { amount } = payment;
      const insurer = payment.insurer ?? 'the chosen company';
      const already = ticket.payment?.paymentStatus === 'Paid';
      if (!already) {
        // The customer's choice is kept on the work item, so staff do not have to read it out of the log.
        ticket.payment = {
          ...ticket.payment, amount, paymentStatus: 'Paid', paymentMode: gateway, transactionId: payment.id, paidAt: new Date().toISOString(),
          ...(payment.insurer ? { insurer: payment.insurer } : {}), ...(payment.row !== undefined ? { quoteRow: payment.row } : {}),
        };
      }
      // Every transaction counts once (the log check above), including one that follows an earlier part payment.
      const before = ticket.payment?.collectedAmount ?? 0;
      ticket.payment = addReceipt(ticket.payment, { amount, receivedOn: todayIst(), mode: gateway, byName: `Customer (${gateway})`, transactionId: payment.id });
      await m.getRepository(TicketHistory).save({ ticketId: ticket.id, changedById: null, changedByName: `Customer (${gateway})`, fieldChanged: 'collected amount', oldValue: String(before), newValue: String(ticket.payment.collectedAmount) });
      const what = already ? 'ANOTHER payment (check for a duplicate)' : 'payment';
      ticket.activityLog = [...(ticket.activityLog ?? []), logEntry(`Online ${what} of ₹${amount} for ${insurer} received (${payment.id})`, `Customer (${gateway})`)];
      // The first payment on an untouched insurance item starts the work.
      const next = already ? null : statusAfterPayment(ticket.status, ticket.ticketType);
      if (next) {
        const from = ticket.status;
        ticket.status = next;
        ticket.activityLog = [...ticket.activityLog, logEntry(`Status moved from ${from} to ${next} after the payment`, 'System (payment)')];
        await m.getRepository(TicketHistory).save({ ticketId: ticket.id, changedById: null, changedByName: 'System (payment)', fieldChanged: 'status', oldValue: from, newValue: next });
      }
      await m.getRepository(Ticket).save(ticket);
      return { duplicate: already, before, after: ticket.payment.collectedAmount ?? 0, ticket: { ticketNumber: ticket.ticketNumber, customerName: ticket.customerName, customerMobile: ticket.customerMobile, ownerId: ticket.assignedToId ?? ticket.createdById } };
    });
    if (outcome) {
      await this.activity?.logAmounts(null, {
        module: 'tickets', entityType: 'ticket', entityId: ticketId, entityLabel: outcome.ticket.ticketNumber,
        metadata: { gateway, transactionId: payment.id, insurer: payment.insurer },
      }, [{ field: `Collected amount (customer paid by ${gateway})`, from: rupees(outcome.before), to: rupees(outcome.after) }]);
    }
    // Told after the payment is safely saved; a message that fails never undoes it.
    if (outcome) await this.tell(outcome.ticket, outcome.duplicate, payment).catch((e) => this.logger.warn(`Payment messages for ${outcome.ticket.ticketNumber} failed: ${e instanceof Error ? e.message : e}`));
  }

  /** The owner of the work item hears of every payment (a second one is flagged); the customer gets a receipt for the first. */
  private async tell(t: { ticketNumber: string; customerName: string; customerMobile: string; ownerId: string | null }, duplicate: boolean, payment: { id: string; amount: number; insurer?: string }) {
    if (!this.notify) return;
    const owner = t.ownerId && this.users ? await this.users.findOneBy({ id: t.ownerId }) : null;
    if (owner) {
      const alert = staffAlert({ ticketNumber: t.ticketNumber, customerName: t.customerName || 'The customer', amount: payment.amount, insurer: payment.insurer, transactionId: payment.id, duplicate });
      await this.notify.tell({ email: owner.email, phone: owner.mobile }, alert.subject, alert.text);
    }
    if (!duplicate && t.customerMobile) {
      await this.notify.tell({ phone: t.customerMobile }, 'Payment received', customerReceipt({ name: t.customerName, amount: payment.amount, insurer: payment.insurer, ticketNumber: t.ticketNumber, transactionId: payment.id }));
    }
  }
}
