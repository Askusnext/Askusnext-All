import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from '../common/access';
import { addReceipt } from './payment-balance';
import { todayIst } from './renewal-calendar';
import { Ticket } from './solutions.entities';
import { TicketHistory } from './ticketing.entities';
import { TicketAccessService } from './ticket-access.service';
import { logEntry } from './tickets.service';
import { cashfreeFrom } from './cashfree-config';
import { ActivityService } from '../activity/activity.service';
import { rupees } from '../activity/amount-log';
import { ticketAmounts } from './ticket-amounts';

const CF_API_VERSION = '2023-08-01';

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    private readonly config: ConfigService,
    private readonly access: TicketAccessService,
    private readonly activity: ActivityService,
  ) {}

  private about(ticket: Ticket) {
    return { module: 'tickets' as const, entityType: 'ticket', entityId: ticket.id, entityLabel: ticket.ticketNumber };
  }

  // Same rule as the ticket screens, so a guessed ticket id gives nothing.
  private async visibleTicket(ticketId: string, user: AuthUser) {
    const ticket = await this.tickets.findOne({ where: { id: ticketId } });
    if (!ticket || !this.access.canAccess(ticket, await this.access.scopeFor(user))) throw new NotFoundException('Ticket not found');
    return ticket;
  }

  private get cashfree() {
    const cf = cashfreeFrom((k) => this.config.get<string>(k));
    if (!cf) {
      throw new InternalServerErrorException('Cashfree not configured. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY (or CASHFREE_PG_CLIENT_ID and CASHFREE_PG_CLIENT_SECRET).');
    }
    return {
      env: cf.production ? 'production' : 'sandbox',
      base: cf.base,
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': cf.appId,
        'x-client-secret': cf.secret,
        'x-api-version': CF_API_VERSION,
      },
    };
  }

  async createOrder(ticketId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    const cf = this.cashfree;

    if (ticket.status === 'Closed' || ticket.status === 'Lost') throw new BadRequestException(`This work item is ${ticket.status === 'Lost' ? 'marked Lost. Reopen' : 'closed. An Admin has to reopen'} it first.`);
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
    if (!cashfreeFrom((k) => this.config.get<string>(k))) {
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
    if (ticket.status === 'Closed' || ticket.status === 'Lost') throw new BadRequestException(`This work item is ${ticket.status === 'Lost' ? 'marked Lost. Reopen' : 'closed. An Admin has to reopen'} it first.`);
    if (ticket.payment?.paymentStatus === 'Paid') throw new BadRequestException('This work item is already paid.');
  }

  private async saveLink(ticket: Ticket, url: string, amount: number, user: AuthUser, what: string) {
    const before = ticket.payment;
    ticket.payment = { ...ticket.payment, amount, linkUrl: url, linkAmount: amount, linkCreatedAt: new Date().toISOString(), paymentStatus: ticket.payment?.paymentStatus || 'Pending' };
    ticket.activityLog = [...(ticket.activityLog ?? []), logEntry(`${what} for ₹${amount}`, user.name)];
    const money = ticketAmounts('payment', before, ticket.payment);
    await this.tickets.manager.transaction(async (m) => {
      await m.getRepository(Ticket).save(ticket);
      if (money.length) await m.getRepository(TicketHistory).save(money.map((c) => ({ ticketId: ticket.id, changedById: user.id, changedByName: user.name, fieldChanged: `amount:${c.field}`, oldValue: c.from, newValue: c.to })));
    });
    await this.activity.logAmounts(user, this.about(ticket), money);
    return { linkUrl: url, linkAmount: amount };
  }

  async verify(ticketId: string, orderId: string, user: AuthUser) {
    const ticket = await this.visibleTicket(ticketId, user);
    const cf = this.cashfree;
    // Only an order this ticket created may mark it paid.
    if (ticket.payment?.transactionId !== orderId) throw new BadRequestException('Order does not belong to this ticket');

    const res = await fetch(`${cf.base}/orders/${encodeURIComponent(orderId)}`, { headers: cf.headers });
    const data = (await res.json()) as { order_status?: string; order_amount?: number; message?: string };
    if (!res.ok) throw new InternalServerErrorException(data?.message || 'Failed to fetch order');

    if (data.order_status === 'PAID' && ticket.payment.paymentStatus !== 'Paid') {
      // What the gateway says was ordered; the tracked amount may have been edited since.
      const received = Number(data.order_amount ?? ticket.payment.amount ?? 0);
      const before = ticket.payment.collectedAmount ?? 0;
      ticket.payment = {
        ...addReceipt(ticket.payment, { amount: received, receivedOn: todayIst(), mode: 'Cashfree', byName: 'Customer (Cashfree)', transactionId: orderId }),
        paymentStatus: 'Paid',
        paymentMode: 'Cashfree',
        transactionId: orderId,
        paidAt: new Date().toISOString(),
      };
      ticket.activityLog = [
        ...(ticket.activityLog ?? []),
        logEntry(`recorded online payment of ₹${received}`, user.name),
      ];
      await this.tickets.save(ticket);
      await this.tickets.manager.getRepository(TicketHistory).save({ ticketId: ticket.id, changedById: user.id, changedByName: user.name, fieldChanged: 'collected amount', oldValue: String(before), newValue: String(ticket.payment.collectedAmount) });
      await this.activity.logAmounts(user, this.about(ticket), [{ field: 'Collected amount (online)', from: rupees(before), to: rupees(ticket.payment.collectedAmount ?? 0) }]);
    }
    return { orderStatus: data.order_status, paymentStatus: ticket.payment.paymentStatus };
  }
}
