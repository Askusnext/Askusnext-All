import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '../common/access';
import { Ticket } from './solutions.entities';
import { TicketAccessService } from './ticket-access.service';
import { logEntry } from './tickets.service';

const CF_API_VERSION = '2023-08-01';

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    private readonly config: ConfigService,
    private readonly access: TicketAccessService,
  ) {}

  // Same rule as the ticket screens, so a guessed ticket id gives nothing.
  private async visibleTicket(ticketId: string, user: AuthUser) {
    const ticket = await this.tickets.findOne({ where: { id: ticketId } });
    if (!ticket || !this.access.canAccess(ticket, await this.access.scopeFor(user))) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  private get cashfree() {
    const appId = this.config.get<string>('CASHFREE_APP_ID');
    const secret = this.config.get<string>('CASHFREE_SECRET_KEY');
    if (!appId || !secret) {
      throw new InternalServerErrorException('Cashfree not configured. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY.');
    }
    const env = (this.config.get<string>('CASHFREE_ENV') ?? 'sandbox').toLowerCase();
    return {
      env,
      base: env === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg',
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': appId,
        'x-client-secret': secret,
        'x-api-version': CF_API_VERSION,
      },
    };
  }

  async createOrder(ticketId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    const cf = this.cashfree;

    const amount = Number(ticket.payment?.amount || 0);
    if (amount <= 0) throw new BadRequestException('Ticket payment amount must be greater than 0');
    if (ticket.payment?.paymentStatus === 'Paid') throw new BadRequestException('Ticket is already paid');

    const orderId = `TKT_${ticket.ticketNumber}_${Date.now()}`;
    const returnBase = this.config.get<string>('SOLUTIONS_WEB_URL') ?? 'http://localhost:3005';
    const res = await fetch(`${cf.base}/orders`, {
      method: 'POST',
      headers: cf.headers,
      body: JSON.stringify({
        order_id: orderId,
        order_amount: amount,
        order_currency: 'INR',
        customer_details: {
          customer_id: String(ticket.customerId),
          customer_name: ticket.customerName || 'Customer',
          customer_email: 'customer@askussolutions.in',
          customer_phone: (ticket.customerMobile || '').replace(/\D/g, '').slice(-10) || '9999999999',
        },
        order_meta: { return_url: `${returnBase}/tickets/${ticketId}?order_id={order_id}` },
        order_note: `Payment for ticket ${ticket.ticketNumber}`,
      }),
    });
    const data = (await res.json()) as { payment_session_id?: string; message?: string };
    if (!res.ok) throw new InternalServerErrorException(data?.message || 'Failed to create Cashfree order');

    ticket.payment = { ...ticket.payment, transactionId: orderId, paymentStatus: ticket.payment.paymentStatus || 'Pending' };
    await this.tickets.save(ticket);
    return { orderId, paymentSessionId: data.payment_session_id, env: cf.env, amount };
  }

  /** A hosted payment link (Cashfree Payment Links) that can be sent to the customer by any means. */
  async createLink(ticketId: string, amount: number, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    this.assertPayable(ticket);
    const phone = (ticket.customerMobile || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) throw new BadRequestException('Add the customer\'s 10-digit mobile number first.');
    if (!this.config.get<string>('CASHFREE_APP_ID') || !this.config.get<string>('CASHFREE_SECRET_KEY')) {
      throw new BadRequestException('The payment gateway is not set up on this server. Paste a payment link instead.');
    }
    const cf = this.cashfree;
    const res = await fetch(`${cf.base}/links`, {
      method: 'POST',
      headers: cf.headers,
      body: JSON.stringify({
        link_id: `${ticket.ticketNumber}_${Date.now()}`.replace(/[^\w-]/g, '_'),
        link_amount: amount,
        link_currency: 'INR',
        link_purpose: `Payment for ${ticket.ticketNumber}`,
        customer_details: { customer_phone: phone, customer_name: ticket.customerName || 'Customer' },
        // The staff member chooses how to share it.
        link_notify: { send_sms: false, send_email: false },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { link_url?: string; message?: string };
    if (!res.ok || !data.link_url) throw new BadRequestException(data.message || 'The payment gateway did not create the link. Try again, or paste one instead.');
    return this.saveLink(ticket, data.link_url, amount, user, 'created a payment link');
  }

  /** A link made elsewhere (the gateway's dashboard, a UPI link). Only web and UPI addresses are accepted. */
  async setLink(ticketId: string, amount: number, url: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    this.assertPayable(ticket);
    const link = url.trim();
    if (!/^(https:\/\/[^\s/]+\.[^\s]+|upi:\/\/pay\?[^\s]+)$/i.test(link)) throw new BadRequestException('Paste a full https:// payment link or a upi://pay link.');
    return this.saveLink(ticket, link, amount, user, 'added a payment link');
  }

  private assertPayable(ticket: Ticket) {
    if (ticket.payment?.paymentStatus === 'Paid') throw new BadRequestException('This work item is already paid.');
  }

  private async saveLink(ticket: Ticket, url: string, amount: number, user: AuthUser, what: string) {
    ticket.payment = { ...ticket.payment, amount, linkUrl: url, linkAmount: amount, linkCreatedAt: new Date().toISOString(), paymentStatus: ticket.payment?.paymentStatus || 'Pending' };
    ticket.activityLog = [...(ticket.activityLog ?? []), logEntry(`${what} for ₹${amount}`, user.name)];
    await this.tickets.save(ticket);
    return { linkUrl: url, linkAmount: amount };
  }

  async verify(ticketId: string, orderId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    const cf = this.cashfree;
    // Only an order this ticket created may mark it paid.
    if (ticket.payment?.transactionId !== orderId) throw new BadRequestException('Order does not belong to this ticket');

    const res = await fetch(`${cf.base}/orders/${encodeURIComponent(orderId)}`, { headers: cf.headers });
    const data = (await res.json()) as { order_status?: string; message?: string };
    if (!res.ok) throw new InternalServerErrorException(data?.message || 'Failed to fetch order');

    if (data.order_status === 'PAID' && ticket.payment.paymentStatus !== 'Paid') {
      ticket.payment = {
        ...ticket.payment,
        paymentStatus: 'Paid',
        paymentMode: 'Cashfree',
        transactionId: orderId,
        paidAt: new Date().toISOString(),
      };
      ticket.activityLog = [
        ...(ticket.activityLog ?? []),
        logEntry(`recorded online payment of ₹${ticket.payment.amount}`, user.name),
      ];
      await this.tickets.save(ticket);
    }
    return { orderStatus: data.order_status, paymentStatus: ticket.payment.paymentStatus };
  }
}
