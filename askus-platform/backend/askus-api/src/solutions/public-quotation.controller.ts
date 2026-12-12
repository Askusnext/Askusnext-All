import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { TicketsService } from './tickets.service';

/** No sign-in: the signed, expiring token in the link is what allows it. Read only, customer figures only. */
@ApiTags('solutions-public-quotations')
@Controller('public/quotations')
export class PublicQuotationController {
  constructor(private readonly tickets: TicketsService) {}

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @Get(':token')
  view(@Param('token') token: string) {
    return this.tickets.publicQuotation(token);
  }
}
