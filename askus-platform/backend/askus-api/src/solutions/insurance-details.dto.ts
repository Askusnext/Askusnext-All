import { BadRequestException } from '@nestjs/common';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsISO8601, Matches, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min,
  ValidateIf, ValidateNested, validateSync, type ValidationError,
} from 'class-validator';
import { COVER_TYPES, FUEL_TYPES, NOMINEE_RELATIONSHIPS, OWNER_TYPES, VEHICLE_TYPES, VEHICLE_USAGES } from './insurance-details.entities';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

class NomineeDto {
  @IsString() @IsNotEmpty() @MaxLength(80) fullName: string;
  @IsIn(NOMINEE_RELATIONSHIPS as unknown as string[]) relationship: string;
  @IsInt() @Min(1) @Max(120) age: number;
}

export class InsuranceDetailsDto {
  @IsIn(VEHICLE_TYPES as unknown as string[]) vehicleType: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(80, { each: true }) accidentCovers?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(80, { each: true }) accessoryCovers?: string[];
  @IsOptional() @IsIn(VEHICLE_USAGES as unknown as string[]) vehicleUsage?: string;
  @IsOptional() @IsString() @MaxLength(80) variant?: string;
  @IsOptional() @Matches(DAY, { message: 'registrationDate must be YYYY-MM-DD' }) @IsISO8601({ strict: true }) registrationDate?: string;
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'manufactureMonth must be YYYY-MM' }) manufactureMonth?: string;
  @IsOptional() @Matches(DAY, { message: 'tpExpiryDate must be YYYY-MM-DD' }) @IsISO8601({ strict: true }) tpExpiryDate?: string;
  @IsOptional() @IsBoolean() claimMade?: boolean;
  @IsOptional() @IsIn(OWNER_TYPES as unknown as string[]) ownerType?: string;
  @IsOptional() @IsBoolean() ownershipTransfer?: boolean;
  // Required only when the vehicle changed hands: the previous owner's details.
  @ValidateIf((o) => o.ownershipTransfer === true) @IsString() @IsNotEmpty() @MaxLength(80) previousOwnerName?: string;
  @ValidateIf((o) => o.ownershipTransfer === true) @IsString() @IsNotEmpty() @MaxLength(300) previousOwnerAddress?: string;
  @ValidateIf((o) => o.ownershipTransfer === true) @IsString() @IsNotEmpty() @MaxLength(60) previousOwnerCity?: string;
  @ValidateIf((o) => o.ownershipTransfer === true) @Matches(/^\d{6}$/, { message: 'previousOwnerPincode must be 6 digits' }) previousOwnerPincode?: string;
  @ValidateIf((o) => o.ownershipTransfer === true) @Matches(/^\d{10}$/, { message: 'previousOwnerPhone must be 10 digits' }) previousOwnerPhone?: string;
  @IsOptional() @IsIn([1, 2, 3]) planDurationYears?: number;
  @IsOptional() @IsIn([0, 500, 750, 1000, 1500, 2000, 2500, 3000]) voluntaryDeductible?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) discountPercent?: number;
  @IsOptional() @IsInt() @Min(1950) @Max(2100) vehicleYear?: number;
  @IsOptional() @IsIn(FUEL_TYPES as unknown as string[]) fuelType?: string;
  @IsOptional() @IsString() @MaxLength(30) vehicleColour?: string;
  @IsOptional() @IsString() @MaxLength(30) chassisNumber?: string;
  @IsOptional() @IsString() @MaxLength(30) engineNumber?: string;
  @IsOptional() @IsString() @MaxLength(300) ownerAddress?: string;
  @IsOptional() @IsString() @MaxLength(60) ownerCity?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'ownerPincode must be 6 digits' }) ownerPincode?: string;
  @IsOptional() @IsIn(['Pending', 'Verified']) kycStatus?: string;

  @IsIn(COVER_TYPES as unknown as string[]) newCoverType: string;

  @ValidateIf((o) => o.newCoverType !== 'Third Party' || o.newIdv != null)
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(10000) @Max(1_000_000_000) newIdv?: number;

  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(80, { each: true }) preferredInsurers?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(80, { each: true }) addOns?: string[];

  // Nominee details are optional; when given, they must be complete and valid.
  @ValidateIf((o) => o.nominee != null)
  @ValidateNested() @Type(() => NomineeDto) nominee?: NomineeDto;
}

const messages = (errors: ValidationError[], path = ''): string[] => errors.flatMap((e) => [
  ...Object.values(e.constraints ?? {}).map((m) => `${path}${m}`),
  ...messages(e.children ?? [], `${path}${e.property}.`),
]);

/** The ticket body is free-form, so this part of it is checked here, as strictly as the other request bodies. */
export function parseInsuranceDetails(raw: unknown): InsuranceDetailsDto {
  if (!raw || typeof raw !== 'object') throw new BadRequestException('Insurance details are not valid');
  const dto = plainToInstance(InsuranceDetailsDto, raw);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length) throw new BadRequestException(messages(errors));
  return dto;
}
