import { Body, Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsInt, Max, Min } from 'class-validator';
import type { Request } from 'express';
import { webOrigin } from './quotation-link';
import { QuotationPaymentService } from './quotation-payment.service';
import { TicketsService } from './tickets.service';

class PayDto {
  @IsInt() @Min(0) @Max(20) row: number;
}

// Cashfree only calls back over https; behind the host's proxy the request itself looks like http.
const publicApi = (req: Request) => {
  const host = req.get('host') ?? '';
  return process.env.PUBLIC_API_URL ?? `${host.startsWith('localhost') ? 'http' : 'https'}://${host}/api`;
};

/** No sign-in: the signed, expiring token in the link is what allows it. Customer figures only. */
@ApiTags('solutions-public-quotations')
@Controller('public/quotations')
export class PublicQuotationController {
  constructor(private readonly tickets: TicketsService, private readonly payments: QuotationPaymentService) {}

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @Get(':token')
  view(@Param('token') token: string) {
    return this.tickets.publicQuotation(token);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/pay')
  pay(@Param('token') token: string, @Body() dto: PayDto, @Req() req: Request) {
    return this.payments.start(token, dto.row, webOrigin(process.env) ?? 'http://localhost:3005', publicApi(req));
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @Get(':token/payment/:linkId')
  payment(@Param('token') token: string, @Param('linkId') linkId: string) {
    return this.payments.status(token, linkId);
  }
}

/** Cashfree's notice that something happened. It is only a nudge: the payment is checked with Cashfree itself. */
@ApiTags('solutions-public-payments')
@Controller('public/payments')
export class CashfreeWebhookController {
  constructor(private readonly payments: QuotationPaymentService) {}

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('cashfree')
  @HttpCode(200)
  async notify(@Body() body: Record<string, any>) {
    const linkId = String(body?.data?.link_id ?? body?.link_id ?? '');
    if (linkId) await this.payments.confirm(linkId);
    return { ok: true };
  }
}
