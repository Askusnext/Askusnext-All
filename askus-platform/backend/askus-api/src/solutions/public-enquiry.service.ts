import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CounterService } from './counter.service';
import { Ticket } from './solutions.entities';
import { logEntry } from './tickets.service';

/** What the public can ask about. Each one is a work item type, so the matching team's Admins see it. */
export const ENQUIRY_SERVICES = {
  Insurance: 'Insurance', Loans: 'Loan', CCBillPayment: 'Credit Card Bill Payment', CCSwipe: 'Credit Card Swipe',
} as const;
export type EnquiryService = keyof typeof ENQUIRY_SERVICES;
export const ENQUIRY_SOURCES = ['instagram', 'facebook', 'youtube', 'other'] as const;
export type EnquirySource = (typeof ENQUIRY_SOURCES)[number];

@Injectable()
export class PublicEnquiryService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    private readonly counter: CounterService,
  ) {}

  async create(dto: { name: string; mobile: string; service: EnquiryService; message?: string; source?: EnquirySource; website?: string }) {
    // A bot gets the same kind of answer, but nothing is saved.
    if (dto.website) return { received: true };
    const label = ENQUIRY_SERVICES[dto.service];
    const from = dto.source ?? 'other';
    // Nobody has proved they own this mobile number, so the enquiry is not linked to any existing customer record.
    const saved = await this.tickets.save(
      this.tickets.create({
        ticketNumber: await this.counter.nextTicketNumber(),
        title: `${label} enquiry - ${dto.name}`,
        ticketType: dto.service,
        status: 'Open',
        priority: 'Medium',
        customerName: dto.name,
        customerMobile: dto.mobile,
        raisedByCustomer: true,
        createdById: null,
        internalNotes: [`Website enquiry. Source: ${from}.`, dto.message ? `Customer message: ${dto.message}` : ''].filter(Boolean).join('\n'),
        activityLog: [logEntry('sent a website enquiry', dto.name)],
      }),
    );
    return { received: true, reference: saved.ticketNumber };
  }
}
