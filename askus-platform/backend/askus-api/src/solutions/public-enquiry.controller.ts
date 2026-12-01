import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { Equals, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { ENQUIRY_SERVICES, ENQUIRY_SOURCES, EnquiryService, EnquirySource, PublicEnquiryService } from './public-enquiry.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateEnquiryDto {
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$))/, '') : value))
  @Matches(/^[6-9]\d{9}$/, { message: 'Enter a valid 10-digit mobile number' }) mobile: string;
  @IsIn(Object.keys(ENQUIRY_SERVICES)) service: EnquiryService;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) message?: string;
  @IsOptional() @IsIn(ENQUIRY_SOURCES as unknown as string[]) source?: EnquirySource;
  @Equals(true, { message: 'Please agree to be contacted' }) consent: boolean;
  /** Hidden on the form. People leave it empty; form-filling bots do not. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
}

/** No sign-in: this is the form that social media links open. It only ever creates, and returns nothing but a reference. */
@ApiTags('solutions-public-enquiries')
@Controller('public/enquiries')
export class PublicEnquiryController {
  constructor(private readonly enquiries: PublicEnquiryService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  @HttpCode(200)
  create(@Body() dto: CreateEnquiryDto) {
    return this.enquiries.create(dto);
  }
}
