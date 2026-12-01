import { BadRequestException } from '@nestjs/common';
import { plainToInstance, Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, validateSync } from 'class-validator';

export const CREDIT_CARD_TYPES = ['CCBillPayment', 'CCSwipe'];
const SWIPE_MODES = ['POS Machine', 'Payment Link', 'QR', 'Online Gateway', 'Other'];
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Only the last 4 digits of a card are ever accepted: there is no field for the full number, CVV, expiry or OTP. */
export class CreditCardDetailsDto {
  @Transform(trim) @IsString() @IsNotEmpty({ message: 'Enter the card bank' }) @MaxLength(80) bank: string;
  @Matches(/^\d{4}$/, { message: 'Enter only the last 4 digits of the card' }) cardLast4: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(100_000_000) amount: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) chargePercent: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100_000_000) chargeAmount: number;
  /** Bill payment only. */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'billDueDate must be YYYY-MM-DD' }) billDueDate?: string;
  /** Swipe only. */
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) swipeMachine?: string;
  @IsOptional() @IsIn(SWIPE_MODES) swipeMode?: string;
}

/** The ticket body is free-form, so this part of it is checked here. The charge is worked out here, not taken from the client. */
export function parseCreditCardDetails(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') throw new BadRequestException('Credit card details are not valid');
  const given = raw as Record<string, unknown>;
  const charge = Math.round(Number(given.amount) * Number(given.chargePercent)) / 100;
  const dto = plainToInstance(CreditCardDetailsDto, { ...given, chargeAmount: charge });
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})));
  return JSON.parse(JSON.stringify(dto));
}
