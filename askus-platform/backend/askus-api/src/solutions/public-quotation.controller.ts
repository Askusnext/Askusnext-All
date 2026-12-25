import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsInt, Max, Min } from 'class-validator';
import type { Request, Response } from 'express';
import { webOrigin } from './quotation-link';
import { renderQuotationPreview } from './quotation-preview-image';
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

  /** The picture a link preview (WhatsApp, SMS apps) shows: every company's amount, readable without opening the page. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Header('Cache-Control', 'public, max-age=300')
  @Header('Content-Type', 'image/png')
  @Get(':token/preview.png')
  async preview(@Param('token') token: string, @Res() res: Response) {
    const q = await this.tickets.publicQuotation(token);
    res.end(await renderQuotationPreview({ customerName: q.customerName, vehicleRegNo: q.vehicleRegNo, makeModel: q.makeModel, quoteDate: q.quoteDate, rows: q.rows }));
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

  /**
   * Where PayU posts the result, both from the customer's browser (then sent back to their quotation) and from its
   * webhook. Nothing is recorded unless PayU's signature is right and PayU confirms the money.
   */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('payu')
  async payu(@Body() body: Record<string, unknown>, @Query('return') token: string | undefined, @Res() res: Response) {
    const txnid = await this.payments.payuResult(body ?? {});
    const web = webOrigin(process.env);
    // Only a token-shaped value is followed, and only back to Askus's own site.
    if (web && token && /^[\w-]+\.\d+\.[\w-]+$/.test(token)) return res.redirect(303, `${web}/q/${token}?paid=${encodeURIComponent(txnid ?? String(body?.txnid ?? 'unknown'))}`);
    return res.status(200).json({ ok: true });
  }
}
