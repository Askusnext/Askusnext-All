import { BadRequestException } from '@nestjs/common';
import { plainToInstance, Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf, validateSync } from 'class-validator';
import { EMPLOYMENT_TYPES, GENDERS, LOAN_TYPES, SALARY_MODES } from './loan-details.entities';

/** Employment types that draw a salary from an employer, so the employer and how it is paid are needed. */
const SALARIED = ['salaried_bank', 'salaried_cash', 'government', 'psu', 'contract'];
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const choices = (v: readonly string[]) => v as unknown as string[];

export class LoanDetailsDto {
  @IsIn(choices(LOAN_TYPES)) loanType: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(1_000_000_000) amount: number;
  @IsInt() @Min(1) @Max(480) tenureMonths: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) purpose?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100_000_000) existingEmi?: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) lender?: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateOfBirth must be YYYY-MM-DD' }) @IsISO8601({ strict: true }) dateOfBirth: string;
  @IsOptional() @IsIn(choices(GENDERS)) gender?: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z]{5}[0-9]{4}[A-Z]$/, { message: 'Enter a valid PAN number (for example ABCDE1234F)' }) panNumber: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string;
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(300) address: string;
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(60) city: string;
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(60) state: string;
  @Matches(/^\d{6}$/, { message: 'Enter a 6-digit pincode' }) pincode: string;

  @IsIn(choices(EMPLOYMENT_TYPES)) employmentType: string;
  @ValidateIf((o) => SALARIED.includes(o.employmentType) || o.employerName != null)
  @Transform(trim) @IsString() @IsNotEmpty({ message: 'Enter the employer name' }) @MaxLength(120) employerName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) designation?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 1 }) @Min(0) @Max(60) workExperienceYears?: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100_000_000) monthlyIncome: number;
  @ValidateIf((o) => SALARIED.includes(o.employmentType) || o.salaryPaymentMode != null)
  @IsIn(choices(SALARY_MODES), { message: 'Choose how the salary is paid' }) salaryPaymentMode?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) salaryBank?: string;
}

/** The ticket body is free-form, so this part of it is checked here, as strictly as the other request bodies. */
export function parseLoanDetails(raw: unknown): LoanDetailsDto {
  if (!raw || typeof raw !== 'object') throw new BadRequestException('Loan details are not valid');
  const dto = plainToInstance(LoanDetailsDto, raw);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})));
  return dto;
}
