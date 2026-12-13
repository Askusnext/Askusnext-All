import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import type { QuotationComparisonData } from './quotation-comparison';
import { readQuoteToken } from './quotation-link';
import { Ticket } from './solutions.entities';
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

/** The work item a payment link was made for, read from the link's own id; null for any other link. */
export function ticketOfLink(linkId: string): string | null {
  const hex = LINK_ID.exec(linkId)?.[1];
  return hex ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : null;
}

/**
 * Cashfree payment for a quotation. The customer taps Pay, a link for exactly that insurer's amount is made, and the
 * work item is marked paid only after asking Cashfree itself: nothing sent by a browser or a webhook is believed.
 */
@Injectable()
export class QuotationPaymentService {
  private readonly logger = new Logger(QuotationPaymentService.name);

  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    private readonly config: ConfigService,
  ) {}

  private async cashfree(path: string, body?: unknown) {
    const appId = this.config.get<string>('CASHFREE_APP_ID');
    const secret = this.config.get<string>('CASHFREE_SECRET_KEY');
    if (!appId || !secret) throw new BadRequestException('Online payment is not set up. Please contact Askus.');
    const live = (this.config.get<string>('CASHFREE_ENV') ?? 'sandbox').toLowerCase() === 'production';
    const res = await fetch(`${live ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg'}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-client-id': appId, 'x-client-secret': secret, 'x-api-version': CF_API_VERSION },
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
  async start(token: string, row: number, webOrigin: string, apiBase: string) {
    const ticket = await this.quoted(token);
    const quote = (ticket.quotationComparison as unknown as QuotationComparisonData | null)?.rows?.[row];
    // The amount always comes from the saved quotation, never from the request.
    const amount = quote?.payable ?? quote?.policyAmount;
    if (!quote || !amount || amount <= 0) throw new BadRequestException('There is no amount to pay for this company yet.');
    if (ticket.payment?.paymentStatus === 'Paid') throw new BadRequestException('This has already been paid. Thank you.');
    const phone = (ticket.customerMobile || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) throw new BadRequestException('Please contact Askus to pay: your mobile number is not on record.');

    const base = `q-${ticket.id.replace(/-/g, '')}-${row}-${createHash('sha256').update(`${quote.insurer}|${amount}`).digest('hex').slice(0, 6)}`;
    // Tapping Pay again reuses the same link; a new one is made only once that has expired or been cancelled.
    for (let attempt = 0; attempt < 5; attempt++) {
      const linkId = attempt ? `${base}-${attempt}` : base;
      const found = await this.cashfree(`/links/${linkId}`);
      if (found.status === 200) {
        if (found.data.link_status === 'ACTIVE') return { url: found.data.link_url };
        if (found.data.link_status === 'PAID') {
          await this.record(ticket.id, found.data);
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

  /** What the customer is shown on coming back from Cashfree. */
  async status(token: string, linkId: string) {
    const ticket = await this.quoted(token);
    if (ticketOfLink(linkId) !== ticket.id) throw new NotFoundException('Payment not found.');
    return this.confirm(linkId);
  }

  /** Asks Cashfree about a link and records it if it has been paid. Safe to call any number of times. */
  async confirm(linkId: string) {
    const ticketId = ticketOfLink(linkId);
    if (!ticketId) return { paid: false };
    const found = await this.cashfree(`/links/${linkId}`);
    if (found.status !== 200 || found.data.link_status !== 'PAID') return { paid: false };
    await this.record(ticketId, found.data);
    return { paid: true, amount: Number(found.data.link_amount_paid ?? found.data.link_amount), insurer: found.data.link_notes?.insurer };
  }

  private async record(ticketId: string, link: CashfreeLink) {
    // Locked, so the webhook and the returning customer cannot both write the same payment.
    await this.tickets.manager.transaction(async (m) => {
      const ticket = await m.getRepository(Ticket).findOne({ where: { id: ticketId }, lock: { mode: 'pessimistic_write' } });
      if (!ticket || ticket.activityLog?.some((a) => a.action?.includes(link.link_id))) return;
      const amount = Number(link.link_amount_paid ?? link.link_amount);
      const insurer = link.link_notes?.insurer ?? 'the chosen company';
      const already = ticket.payment?.paymentStatus === 'Paid';
      if (!already) {
        ticket.payment = { ...ticket.payment, amount, paymentStatus: 'Paid', paymentMode: 'Cashfree', transactionId: link.link_id, paidAt: new Date().toISOString() };
      }
      const what = already ? 'ANOTHER payment (check for a duplicate)' : 'payment';
      ticket.activityLog = [...(ticket.activityLog ?? []), logEntry(`Online ${what} of ₹${amount} for ${insurer} received (${link.link_id})`, 'Customer (Cashfree)')];
      await m.getRepository(Ticket).save(ticket);
    });
  }
}
