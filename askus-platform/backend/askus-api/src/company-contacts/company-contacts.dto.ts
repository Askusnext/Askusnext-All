import { Transform } from 'class-transformer';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { COMPANY_TYPES, CONTACT_PURPOSES } from './company-contacts.entities';

const text = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/[^\S\n]+/g, ' ').trim() : value);
/** "+91 98765 43210", "098765-43210" and "9876543210" are one number; a landline or 1800 number stays as it is. */
export const cleanPhone = (v: string) => {
  const s = v.replace(/[\s().-]/g, '');
  const mobile = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(s);
  return mobile ? mobile[1] : s;
};
const phone = ({ value }: { value: unknown }) => (typeof value === 'string' ? cleanPhone(value) || null : value);
const PHONE = /^\+?\d{8,14}$/;

/** The whole contact, for adding and for saving an edit. */
export class CompanyContactDto {
  @Transform(text) @IsString() @IsNotEmpty({ message: 'Enter the name.' }) @MaxLength(80) name: string;
  @Transform(text) @IsString() @IsNotEmpty({ message: 'Enter their role.' }) @MaxLength(80) role: string;
  @Transform(text) @IsString() @IsNotEmpty({ message: 'Enter the company.' }) @MaxLength(100) company: string;
  @IsIn(COMPANY_TYPES, { message: 'Choose the type of company.' }) companyType: string;
  @IsArray() @ArrayNotEmpty({ message: 'Choose what to contact them for.' }) @ArrayUnique() @IsIn(CONTACT_PURPOSES, { each: true }) purposes: string[];
  @Transform(phone) @IsString({ message: 'Enter the phone number.' }) @Matches(PHONE, { message: 'Enter a correct phone number.' }) phone: string;
  @IsOptional() @Transform(phone) @Matches(PHONE, { message: 'Enter a correct second phone number.' }) altPhone?: string | null;
  @Transform(text) @IsEmail({}, { message: 'Enter a correct email address.' }) @MaxLength(120) email: string;
  @IsOptional() @Transform(text) @IsString() @MaxLength(100) branch?: string | null;
  @IsOptional() @Transform(text) @IsString() @MaxLength(40) ourCode?: string | null;
  @IsOptional() @Transform(text) @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
