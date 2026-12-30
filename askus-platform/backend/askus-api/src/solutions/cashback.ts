import { BadRequestException } from '@nestjs/common';
import { REFERRAL_MAX, referralTooHigh } from './quotation-comparison';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export const CASHBACK_MODES = ['UPI', 'Bank Transfer', 'Cheque', 'Cash', 'Online payment link'];

/** How one cashback amount was actually sent. */
export interface CashbackPayment { mode: string; reference: string; paidOn: string }

/** Cashback shared out of a piece of business. Both amounts are stated before closing; 0 means nothing was shared. */
export interface Cashback {
  customerAmount: number; partnerAmount: number; partnerName: string | null;
  customerPayment: CashbackPayment | null; partnerPayment: CashbackPayment | null;
}

export class CashbackPaymentDto {
  @IsString() @MaxLength(20) mode: string;
  @IsString() @MaxLength(80) reference: string;
  @IsString() @MaxLength(10) paidOn: string;
}

export class CashbackDto {
  @IsNumber() @Min(0) @Max(10_000_000) customerAmount: number;
  @IsNumber() @Min(0) @Max(10_000_000) partnerAmount: number;
  @IsOptional() @IsString() @MaxLength(120) partnerName?: string | null;
  @IsOptional() @ValidateNested() @Type(() => CashbackPaymentDto) customerPayment?: CashbackPaymentDto | null;
  @IsOptional() @ValidateNested() @Type(() => CashbackPaymentDto) partnerPayment?: CashbackPaymentDto | null;
}

/** Today in India, as YYYY-MM-DD. */
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

function requirePayment(input: Partial<CashbackPayment> | null | undefined, who: string): CashbackPayment {
  const mode = String(input?.mode ?? '');
  const reference = String(input?.reference ?? '').trim().slice(0, 80);
  const paidOn = String(input?.paidOn ?? '');
  if (!CASHBACK_MODES.includes(mode) || !reference) throw new BadRequestException(`Enter the payment mode and reference number of the ${who} cashback.`);
  const real = /^\d{4}-\d{2}-\d{2}$/.test(paidOn) && !Number.isNaN(Date.parse(paidOn)) && new Date(paidOn).toISOString().startsWith(paidOn);
  if (!real || paidOn > today()) throw new BadRequestException(`Enter the date the ${who} cashback was paid (not a future date).`);
  return { mode, reference, paidOn };
}

/** `discount`: the customer's part was taken off what they paid, so there is no payment of it to record. */
export function requireCashback(input: unknown, savedReferral?: number, discount = false, referralKept = false): Cashback {
  const c = (input ?? {}) as Partial<Cashback>;
  const amount = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10_000_000;
  if (!amount(c.customerAmount) || !amount(c.partnerAmount)) throw new BadRequestException('Before closing, enter the cashback shared with the customer and with the business partner (0 if none).');
  if (referralTooHigh(c.partnerAmount, savedReferral)) throw new BadRequestException(`The referral commission can be at most ₹${REFERRAL_MAX.toLocaleString('en-IN')}.`);
  const partnerName = typeof c.partnerName === 'string' ? c.partnerName.trim().slice(0, 120) : '';
  if (c.partnerAmount! > 0 && !partnerName) throw new BadRequestException('Enter the business partner’s name.');
  return {
    customerAmount: c.customerAmount!,
    partnerAmount: c.partnerAmount!,
    partnerName: c.partnerAmount! > 0 ? partnerName : null,
    customerPayment: c.customerAmount! > 0 && !discount ? requirePayment(c.customerPayment, 'customer') : null,
    partnerPayment: c.partnerAmount! > 0 && !referralKept ? requirePayment(c.partnerPayment, 'business partner') : null,
  };
}

const paidText = (p: CashbackPayment | null) => (p ? ` [${p.mode}, ${p.reference}, ${p.paidOn}]` : '');

export const cashbackText = (c: Cashback) =>
  `Customer ₹${c.customerAmount}${paidText(c.customerPayment)}, Business partner ₹${c.partnerAmount}${c.partnerName ? ` (${c.partnerName})` : ''}${paidText(c.partnerPayment)}`;
