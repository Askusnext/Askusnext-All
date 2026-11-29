import { BadRequestException } from '@nestjs/common';
import { plainToInstance, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsDefined, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min,
  ValidateIf, ValidateNested, validateSync, type ValidationError,
} from 'class-validator';
import { COVER_TYPES, FUEL_TYPES, NOMINEE_RELATIONSHIPS, VEHICLE_TYPES } from './insurance-details.entities';

class NomineeDto {
  @IsString() @IsNotEmpty() @MaxLength(80) fullName: string;
  @IsIn(NOMINEE_RELATIONSHIPS as unknown as string[]) relationship: string;
  @IsInt() @Min(1) @Max(120) age: number;
}

export class InsuranceDetailsDto {
  @IsIn(VEHICLE_TYPES as unknown as string[]) vehicleType: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(80, { each: true }) accidentCovers?: string[];
  @IsOptional() @IsIn([1, 2, 3]) planDurationYears?: number;
  @IsOptional() @IsInt() @Min(1950) @Max(2100) vehicleYear?: number;
  @IsOptional() @IsIn(FUEL_TYPES as unknown as string[]) fuelType?: string;
  @IsOptional() @IsString() @MaxLength(30) vehicleColour?: string;
  @IsOptional() @IsString() @MaxLength(30) chassisNumber?: string;
  @IsOptional() @IsString() @MaxLength(30) engineNumber?: string;
  @IsOptional() @IsString() @MaxLength(300) ownerAddress?: string;

  @IsIn(COVER_TYPES as unknown as string[]) newCoverType: string;

  @ValidateIf((o) => o.newCoverType === 'Comprehensive' || o.newIdv != null)
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(10000) @Max(1_000_000_000) newIdv?: number;

  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(80, { each: true }) preferredInsurers?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(80, { each: true }) addOns?: string[];

  @IsDefined() @ValidateNested() @Type(() => NomineeDto) nominee: NomineeDto;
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
