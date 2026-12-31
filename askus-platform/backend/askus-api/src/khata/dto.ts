import { applyDecorators } from '@nestjs/common';
import { OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import { IsDay, IsGstin, IsMobile, IsPaise, Trim, TrimToNull } from './common/util';
import { PERMISSIONS, Permission } from './access';
import { LANGS, Lang } from './messages';

const MODES = ['CASH', 'ONLINE'] as const;
type Mode = (typeof MODES)[number];
export const MAX_QTY = 1_000_000_000;
export const BUSINESS_TYPES = ['RETAILER', 'WHOLESALER', 'MANUFACTURER', 'DISTRIBUTOR', 'SERVICES', 'OTHER'] as const;

export const BILL_DESIGNS = ['CLASSIC', 'BAND', 'BOXED', 'ROLL'] as const;
export type BillDesign = (typeof BILL_DESIGNS)[number];
const IsBillColor = () => applyDecorators(Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value)), Matches(/^#[0-9A-F]{6}$/, { message: 'Choose a colour' }));

export class BusinessDto {
  @Trim() @IsString() @Length(1, 120) name: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) category?: string | null;
  @IsOptional() @IsMobile() phone?: string | null;
  @IsOptional() @TrimToNull() @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'Enter a valid email' }) @MaxLength(160) email?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(400) address?: string | null;
  @IsOptional() @IsGstin() gstin?: string | null;
  @IsOptional() @TrimToNull() @Matches(/^\d{2}$/, { message: 'Choose a state' }) stateCode?: string | null;
  @IsOptional() @TrimToNull() @Matches(/^[\w.-]{2,60}@[A-Za-z][\w.-]{1,38}$/, { message: 'Enter a UPI ID like shop@okbank' }) upiId?: string | null;
  @IsOptional() @Trim() @Matches(/^[A-Z0-9]{1,4}$/, { message: 'Use 1 to 4 capital letters or digits for the bill prefix' }) invoicePrefix?: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) invoiceTerms?: string | null;
  @IsOptional() @IsIn(BUSINESS_TYPES) businessType?: (typeof BUSINESS_TYPES)[number] | null;
  @IsOptional() @IsUUID() logoFileId?: string | null;
  /** Off: a sale cannot take stock below zero. */
  @IsOptional() @IsBoolean() allowNegativeStock?: boolean;
  @IsOptional() @IsBoolean() dailySummary?: boolean;
  @IsOptional() @IsBoolean() weeklySummary?: boolean;
  @IsOptional() @IsBoolean() monthlyReport?: boolean;
  @IsOptional() @IsIn(BILL_DESIGNS) billDesign?: BillDesign;
  @IsOptional() @IsBillColor() billColor?: string;
  /** Leaves room for a signature at the end of a bill. */
  @IsOptional() @IsBoolean() billSignature?: boolean;
  /** One point for every this much spent. null turns points off. */
  @IsOptional() @IsPaise(100) loyaltyEarnPaise?: number | null;
  @IsOptional() @IsPaise(1) loyaltyValuePaise?: number | null;
  /** Above these, someone who can approve has to agree. null: no limit. */
  @IsOptional() @IsInt() @Min(0) @Max(10000) approveDiscountBps?: number | null;
  @IsOptional() @IsPaise() approveReturnPaise?: number | null;
  @IsOptional() @IsPaise() approvePurchasePaise?: number | null;
  /** Offers to tell the customer right after an entry or a bill is saved. */
  @IsOptional() @IsBoolean() tellCustomers?: boolean;
  /** The language of messages to customers. */
  @IsOptional() @IsIn(LANGS) messageLang?: Lang;
}
export class BusinessPatch extends PartialType(BusinessDto) {}

export class MemberDto {
  @IsMobile() mobile: string;
  @Trim() @IsString() @Length(1, 120) name: string;
  @IsIn(['MANAGER', 'STAFF']) role: 'MANAGER' | 'STAFF';
  /** A role made by the owner. It decides what this person can do instead of Manager or Staff. */
  @IsOptional() @IsUUID() roleId?: string | null;
}
export class MemberPatch extends PartialType(OmitType(MemberDto, ['mobile'] as const)) {}

export class RoleDto {
  @Trim() @IsString() @Length(1, 40) name: string;
  @IsArray() @ArrayMaxSize(20) @ArrayUnique() @IsIn(Object.keys(PERMISSIONS), { each: true }) permissions: Permission[];
}

export class PartyDto {
  @IsIn(['CUSTOMER', 'SUPPLIER']) type: 'CUSTOMER' | 'SUPPLIER';
  @Trim() @IsString() @Length(1, 120) name: string;
  @IsOptional() @IsMobile() mobile?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(400) address?: string | null;
  @IsOptional() @IsGstin() gstin?: string | null;
  @IsOptional() @TrimToNull() @Matches(/^\d{2}$/, { message: 'Choose a state' }) stateCode?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) notes?: string | null;
  @IsOptional() @IsPaise() creditLimitPaise?: number | null;
  @IsOptional() @IsDay() dueDate?: string | null;
  @IsOptional() @IsUUID() priceListId?: string | null;
  @IsOptional() @IsBoolean() autoRemind?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value)) @IsString({ each: true }) @Length(1, 30, { each: true }) tags?: string[];
}
export class PartyPatch extends PartialType(OmitType(PartyDto, ['type'] as const)) {}
export class NewPartyDto extends PartyDto {
  /** Positive: they owe the shop. Negative: the shop owes them. */
  @IsOptional() @IsInt() @Min(-1e13) @Max(1e13) openingPaise?: number;
}
export class ImportPartiesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => NewPartyDto) rows: NewPartyDto[];
}
export class PartyQuery {
  @IsOptional() @IsIn(['CUSTOMER', 'SUPPLIER']) type?: 'CUSTOMER' | 'SUPPLIER';
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @IsIn(['all', 'get', 'give', 'settled', 'due', 'quiet', 'archived']) filter?: 'all' | 'get' | 'give' | 'settled' | 'due' | 'quiet' | 'archived';
  @IsOptional() @IsIn(['recent', 'name', 'highest', 'oldest']) sort?: 'recent' | 'name' | 'highest' | 'oldest';
  @IsOptional() @IsString() @MaxLength(30) tag?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2000) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}
/** Rules for the link a customer opens. */
export class ShareDto {
  @IsOptional() @IsDay() expiresOn?: string | null;
  /** null removes the PIN. Leave out to keep it. */
  @IsOptional() @Matches(/^\d{4,6}$/, { message: 'Use 4 to 6 digits' }) pin?: string | null;
}
export class PinDto { @IsOptional() @IsString() @MaxLength(6) pin?: string }

export class EntryDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsIn(['GAVE', 'GOT']) kind: 'GAVE' | 'GOT';
  @IsPaise(1) amountPaise: number;
  @IsDay() entryDate: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) note?: string | null;
  /** Set only when money really changed hands: it then also appears in the cashbook. */
  @IsOptional() @IsIn(MODES) mode?: Mode | null;
  @IsOptional() @IsUUID() fileId?: string | null;
}

export class RemindDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID(undefined, { each: true }) partyIds: string[];
  @IsIn(['WHATSAPP', 'SMS', 'SHARE']) channel: 'WHATSAPP' | 'SMS' | 'SHARE';
}

export class ItemDto {
  @IsOptional() @IsIn(['PRODUCT', 'SERVICE']) kind?: 'PRODUCT' | 'SERVICE';
  @Trim() @IsString() @Length(1, 160) name: string;
  @IsOptional() @Trim() @IsString() @Length(1, 12) unit?: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) sku?: string | null;
  @IsOptional() @TrimToNull() @Matches(/^\d{4,8}$/, { message: 'HSN/SAC is 4 to 8 digits' }) hsn?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) category?: string | null;
  @IsOptional() @IsPaise() salePricePaise?: number;
  @IsOptional() @IsPaise() purchasePricePaise?: number;
  @IsOptional() @IsBoolean() taxInclusive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) gstBps?: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) lowStockMilli?: number;
  /** How much to order when it runs low. */
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) reorderMilli?: number;
  @IsOptional() @TrimToNull() @Matches(/^[\x21-\x7e]{3,48}$/, { message: 'A barcode is 3 to 48 letters or digits without spaces' }) barcode?: string | null;
  @IsOptional() @IsBoolean() trackBatches?: boolean;
  @IsOptional() @IsBoolean() online?: boolean;
  @IsOptional() @IsUUID() photoFileId?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) description?: string | null;
}
export class ItemPatch extends PartialType(OmitType(ItemDto, ['kind'] as const)) {}
export class NewItemDto extends ItemDto {
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) openingMilli?: number;
}
class VariantDto {
  /** An item the shop already has. Leave out to add a new one. */
  @IsOptional() @IsUUID() itemId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value)) @IsString({ each: true }) @Length(1, 24, { each: true }) options: string[];
  @IsPaise() salePricePaise: number;
  @IsOptional() @IsPaise() purchasePricePaise?: number;
  @IsOptional() @TrimToNull() @Matches(/^[\x21-\x7e]{3,48}$/, { message: 'A barcode is 3 to 48 letters or digits without spaces' }) barcode?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) sku?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) lowStockMilli?: number;
  /** Only for a new one. */
  @IsOptional() @IsInt() @Min(0) @Max(MAX_QTY) openingMilli?: number;
}
/** One thing sold in several sizes or colours. What is set here goes to every one of them. */
export class ItemGroupDto {
  @Trim() @IsString() @Length(1, 80) name: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @ArrayUnique() @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value)) @IsString({ each: true }) @Length(1, 20, { each: true }) optionNames: string[];
  @IsOptional() @Trim() @IsString() @Length(1, 12) unit?: string;
  @IsOptional() @TrimToNull() @Matches(/^\d{4,8}$/, { message: 'HSN/SAC is 4 to 8 digits' }) hsn?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) category?: string | null;
  @IsOptional() @IsBoolean() taxInclusive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) gstBps?: number;
  @IsOptional() @IsBoolean() trackBatches?: boolean;
  @IsOptional() @IsBoolean() online?: boolean;
  @IsOptional() @IsUUID() photoFileId?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) description?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => VariantDto) variants: VariantDto[];
  /** Ones to archive. Every other one must be in the list, so nobody else's change is lost. */
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID(undefined, { each: true }) removeIds?: string[];
}
export class StockDto {
  @IsIn(['IN', 'OUT']) reason: 'IN' | 'OUT';
  @IsInt() @Min(1) @Max(MAX_QTY) qtyMilli: number;
  @IsDay() moveDate: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(40) batchNo?: string | null;
  @IsOptional() @IsDay() expiryDate?: string | null;
}
export class ItemQuery {
  /** What sold most often in the last month first, for the counter. */
  @IsOptional() @IsIn(['sold']) sort?: 'sold';
  @IsOptional() @IsIn(['true', 'false']) archived?: 'true' | 'false';
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}
export class LocationDto { @Trim() @IsString() @Length(1, 60) name: string }
class QtyLineDto {
  @IsUUID() itemId: string;
  @IsInt() @Min(1) @Max(MAX_QTY) qtyMilli: number;
}
export class TransferDto {
  @IsOptional() @IsUUID() clientId?: string;
  /** null is the shop itself. */
  @IsOptional() @IsUUID() fromLocationId?: string | null;
  @IsOptional() @IsUUID() toLocationId?: string | null;
  @IsDay() moveDate: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ArrayUnique((l: QtyLineDto) => l.itemId) @ValidateNested({ each: true }) @Type(() => QtyLineDto) lines: QtyLineDto[];
}
class PriceDto { @IsUUID() itemId: string; @IsPaise() pricePaise: number }
export class PriceListDto {
  @Trim() @IsString() @Length(1, 60) name: string;
  @IsArray() @ArrayMaxSize(5000) @ArrayUnique((p: PriceDto) => p.itemId) @ValidateNested({ each: true }) @Type(() => PriceDto) items: PriceDto[];
}
class LabelDto { @IsUUID() itemId: string; @IsInt() @Min(1) @Max(200) copies: number }
export class LabelsDto {
  /** Bars for shop scanners, or a QR code, which phones read from any side. */
  @IsOptional() @IsIn(['BAR', 'QR']) code?: 'BAR' | 'QR';
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LabelDto) rows: LabelDto[];
}
/** How a bill would look, before the shop saves the choice. */
export class BillLookQuery {
  @IsOptional() @IsIn(BILL_DESIGNS) design?: BillDesign;
  @IsOptional() @IsBillColor() color?: string;
  @IsOptional() @IsIn(['true', 'false']) signature?: 'true' | 'false';
}

const IsCode = () => applyDecorators(Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value)), Matches(/^[A-Z0-9]{3,20}$/, { message: 'A coupon code is 3 to 20 letters or digits' }));
export class CouponDto {
  @IsCode() code: string;
  /** One of the two. */
  @IsOptional() @IsInt() @Min(1) @Max(10000) percentBps?: number | null;
  @IsOptional() @IsPaise(1) amountPaise?: number | null;
  /** The most a percentage can take off. */
  @IsOptional() @IsPaise(1) maxPaise?: number | null;
  @IsOptional() @IsPaise() minBillPaise?: number;
  @IsOptional() @IsDay() startsOn?: string | null;
  @IsOptional() @IsDay() endsOn?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) maxUses?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(1000) perCustomerUses?: number | null;
  /** Buyers can type it in the online shop. */
  @IsOptional() @IsBoolean() online?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class CouponCheckDto {
  @IsCode() code: string;
  @IsOptional() @IsUUID() partyId?: string | null;
  @IsPaise() totalPaise: number;
  /** The bill being changed, which may already have this coupon. */
  @IsOptional() @IsUUID() billId?: string;
}

export const BILL_TYPES = ['SALE', 'PURCHASE', 'SALE_RETURN', 'PURCHASE_RETURN', 'ESTIMATE'] as const;
export type BillType = (typeof BILL_TYPES)[number];
export class BillLineDto {
  @IsOptional() @IsUUID() itemId?: string | null;
  @Trim() @IsString() @Length(1, 160) name: string;
  @IsOptional() @TrimToNull() @Matches(/^\d{4,8}$/, { message: 'HSN/SAC is 4 to 8 digits' }) hsn?: string | null;
  @Trim() @IsString() @Length(1, 12) unit: string;
  @IsInt() @Min(1) @Max(MAX_QTY) qtyMilli: number;
  @IsPaise() pricePaise: number;
  @IsOptional() @IsPaise() discountPaise?: number;
  @IsOptional() @IsBoolean() taxInclusive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) gstBps?: number;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(40) batchNo?: string | null;
  @IsOptional() @IsDay() expiryDate?: string | null;
}
export class BillDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsIn(BILL_TYPES) type: BillType;
  @IsOptional() @IsUUID() partyId?: string | null;
  /** Walk-in customer name when no party is chosen. */
  @IsOptional() @TrimToNull() @IsString() @MaxLength(120) partyName?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(40) referenceNo?: string | null;
  @IsDay() billDate: string;
  @IsOptional() @IsDay() dueDate?: string | null;
  @IsOptional() @TrimToNull() @Matches(/^\d{2}$/, { message: 'Choose a state' }) stateCode?: string | null;
  @IsOptional() @IsPaise() paidPaise?: number;
  @IsOptional() @IsIn(MODES) mode?: Mode;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) notes?: string | null;
  @IsOptional() @IsUUID() locationId?: string | null;
  /** The draft this bill was finished from. It is removed in the same step. */
  @IsOptional() @IsUUID() draftId?: string;
  @IsOptional() @IsCode() couponCode?: string | null;
  /** A photo of the paper bill. */
  @IsOptional() @IsUUID() fileId?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => BillLineDto) lines: BillLineDto[];
}
/** One piece of text the phone read, with its place on the page. */
export class CellDto {
  @IsString() @MaxLength(300) text: string;
  @IsNumber() x: number;
  @IsNumber() y: number;
  @IsNumber() w: number;
  @IsNumber() h: number;
}
export class ReadBillDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1500) @ValidateNested({ each: true }) @Type(() => CellDto) cells: CellDto[] }
export class DraftDto {
  @IsIn(BILL_TYPES) type: BillType;
  @Trim() @IsString() @Length(1, 120) title: string;
  @IsPaise() totalPaise: number;
  /** The unfinished form exactly as it stands. It is checked when it becomes a bill. */
  @IsObject() data: object;
}

class OrderLineDto {
  @IsOptional() @IsUUID() itemId?: string | null;
  @Trim() @IsString() @Length(1, 160) name: string;
  @IsOptional() @TrimToNull() @Matches(/^\d{4,8}$/, { message: 'HSN/SAC is 4 to 8 digits' }) hsn?: string | null;
  @Trim() @IsString() @Length(1, 12) unit: string;
  @IsInt() @Min(1) @Max(MAX_QTY) qtyMilli: number;
  @IsPaise() pricePaise: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000) gstBps?: number;
}
export class PurchaseOrderDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsUUID() partyId: string;
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsDay() orderDate: string;
  @IsOptional() @IsDay() expectedDate?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) notes?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OrderLineDto) lines: OrderLineDto[];
}
class ReceiveLineDto {
  @IsUUID() lineId: string;
  @IsInt() @Min(1) @Max(MAX_QTY) qtyMilli: number;
  @IsPaise() pricePaise: number;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(40) batchNo?: string | null;
  @IsOptional() @IsDay() expiryDate?: string | null;
}
export class ReceiveDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsDay() billDate: string;
  @IsOptional() @IsDay() dueDate?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(40) referenceNo?: string | null;
  @IsOptional() @IsPaise() paidPaise?: number;
  @IsOptional() @IsIn(MODES) mode?: Mode;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ArrayUnique((l: ReceiveLineDto) => l.lineId) @ValidateNested({ each: true }) @Type(() => ReceiveLineDto) lines: ReceiveLineDto[];
}
export const APPROVAL_KINDS = ['BILL', 'BILL_EDIT', 'BILL_CANCEL', 'PURCHASE_ORDER'] as const;
export class ApprovalDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsIn(APPROVAL_KINDS) kind: (typeof APPROVAL_KINDS)[number];
  /** The bill to change or cancel. */
  @IsOptional() @IsUUID() billId?: string;
  @IsOptional() @ValidateNested() @Type(() => BillDto) bill?: BillDto;
  @IsOptional() @ValidateNested() @Type(() => PurchaseOrderDto) order?: PurchaseOrderDto;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
}
export class DecisionDto { @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null }

export const TICKET_TOPICS = ['HELP', 'PROBLEM', 'MONEY', 'IDEA'] as const;
export class TicketMessageDto {
  @Trim() @IsString() @Length(1, 2000) text: string;
  @IsOptional() @IsUUID() fileId?: string | null;
}
export class TicketDto extends TicketMessageDto {
  @IsIn(TICKET_TOPICS) topic: (typeof TICKET_TOPICS)[number];
  @Trim() @IsString() @Length(3, 120) subject: string;
}

export class BillPaymentDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsPaise(1) amountPaise: number;
  @IsIn(MODES) mode: Mode;
  @IsDay() entryDate: string;
}
export class RangeQuery {
  @IsOptional() @IsDay() from?: string;
  @IsOptional() @IsDay() to?: string;
}
export class PageQuery extends RangeQuery {
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}
export class BillQuery extends PageQuery {
  @IsOptional() @IsIn(BILL_TYPES) type?: BillType;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsIn(['all', 'unpaid', 'paid', 'cancelled']) status?: 'all' | 'unpaid' | 'paid' | 'cancelled';
  @IsOptional() @IsString() @MaxLength(60) q?: string;
}

export class CashQuery extends PageQuery {
  /** 'expense' leaves out money moved around, such as bank deposits and owner withdrawals. */
  @IsOptional() @IsIn(['all', 'expense']) kind?: 'all' | 'expense';
}

export class CashDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsIn(['IN', 'OUT']) direction: 'IN' | 'OUT';
  @IsIn(MODES) mode: Mode;
  @IsPaise(1) amountPaise: number;
  @IsDay() entryDate: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) category?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) note?: string | null;
  @IsOptional() @IsUUID() fileId?: string | null;
}

// ── Payments to come ──
export class RepeatDto {
  @Trim() @IsString() @Length(1, 60) category: string;
  @IsPaise(1) amountPaise: number;
  @IsIn(MODES) mode: Mode;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
  /** The next time it is due. It comes back on the same day of every month, or on the last day of a shorter one. */
  @IsDay() nextOn: string;
  /** Added to the cashbook by itself. Otherwise it waits until someone says it was paid. */
  @IsBoolean() auto: boolean;
}
export class RepeatDueDto {
  /** The due date on the screen. If that one is already done, nothing happens. */
  @IsDay() dueOn: string;
  @IsOptional() @IsPaise(1) amountPaise?: number;
  @IsOptional() @IsIn(MODES) mode?: Mode;
  @IsOptional() @IsDay() entryDate?: string;
}
class PlanPartDto { @IsDay() dueOn: string; @IsPaise(1) amountPaise: number }
export class PlanPaymentsDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsUUID() partyId: string;
  @IsOptional() @IsUUID() billId?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(36) @ValidateNested({ each: true }) @Type(() => PlanPartDto) parts: PlanPartDto[];
}
export class PlanChangeDto {
  @IsDay() dueOn: string;
  @IsPaise(1) amountPaise: number;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
}
export class PlanPaidDto {
  @IsPaise(1) amountPaise: number;
  @IsIn(MODES) mode: Mode;
  @IsDay() entryDate: string;
}

export class ClosingDto {
  @IsDay() dayDate: string;
  @IsPaise() countedPaise: number;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
  /** Adds a cashbook entry for the difference, so cash in hand matches what was counted. */
  @IsOptional() @IsBoolean() adjust?: boolean;
}

export class NoteDto {
  @Trim() @IsString() @Length(1, 500) text: string;
  @IsOptional() @IsDay() followUpOn?: string | null;
}
export class DoneDto { @IsBoolean() done: boolean }
export class PointsDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsInt() @Min(1) @Max(10_000_000) points: number;
}
export class ReminderRuleDto {
  @IsBoolean() enabled: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(30) beforeDays?: number | null;
  @IsBoolean() onDue: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(60) repeatDays?: number | null;
  @IsInt() @Min(9) @Max(19) sendHour: number;
}
export class ExportDto {
  @IsString() @MaxLength(30) report: string;
  @IsOptional() @IsIn(['pdf', 'xlsx']) format?: 'pdf' | 'xlsx';
  @IsOptional() @IsDay() from?: string;
  @IsOptional() @IsDay() to?: string;
  @IsOptional() @IsUUID() partyId?: string;
}
export const HOME_CARDS = ['figures', 'chart', 'due', 'low', 'top', 'recent'] as const;
export class HomeDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(12) @ArrayUnique() @IsIn(HOME_CARDS, { each: true }) cards: (typeof HOME_CARDS)[number][] }

// ── Ratings ──
export class RatingDto {
  @IsInt() @Min(1) @Max(5) stars: number;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) text?: string | null;
}
export class PartyRatingDto extends RatingDto { @IsOptional() @IsString() @MaxLength(6) pin?: string }
export class RatingAnswerDto {
  @IsOptional() @TrimToNull() @IsString() @MaxLength(500) reply?: string | null;
  /** Hides the words from the online shop. The stars always count. */
  @IsOptional() @IsBoolean() hidden?: boolean;
}

// ── Payment links ──
export class GatewayDto {
  @Trim() @Matches(/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/, { message: 'The key ID starts with rzp_live_ or rzp_test_' }) keyId: string;
  /** Leave out to keep the saved one. */
  @IsOptional() @Trim() @IsString() @Length(8, 120) keySecret?: string;
}
export class PaymentLinkDto {
  @IsOptional() @IsUUID() clientId?: string;
  /** One of the two. A bill already names its customer. */
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsUUID() billId?: string;
  @IsPaise(100) amountPaise: number;
}
export class LinkQuery extends PageQuery {
  @IsOptional() @IsUUID() billId?: string;
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsIn(['OPEN', 'PAID', 'CHECK', 'SETTLED', 'CANCELLED']) status?: string;
}
export class SettleDto { @IsIn(['KHATA', 'IGNORE']) as: 'KHATA' | 'IGNORE' }
export class ApiKeyDto {
  @Trim() @IsString() @Length(1, 40) name: string;
  @IsBoolean() canWrite: boolean;
}
export class PlanDto { @IsString() @MaxLength(12) plan: string }

export class StoreDto {
  @Trim() @Matches(/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/, { message: 'Use 3 to 40 small letters, digits or hyphens for the address' }) slug: string;
  @IsBoolean() enabled: boolean;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(160) headline?: string | null;
  @IsBoolean() delivers: boolean;
  @IsPaise() deliveryPaise: number;
  @IsPaise() minOrderPaise: number;
  /** Shows buyers' ratings in the online shop. */
  @IsOptional() @IsBoolean() showRatings?: boolean;
}
export class StoreOrderDto {
  @IsUUID() clientId: string;
  @Trim() @IsString() @Length(1, 120) name: string;
  @IsMobile() mobile: string;
  /** Empty: the buyer collects it. */
  @IsOptional() @TrimToNull() @IsString() @MaxLength(400) address?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
  @IsOptional() @IsCode() couponCode?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique((l: QtyLineDto) => l.itemId) @ValidateNested({ each: true }) @Type(() => QtyLineDto) lines: QtyLineDto[];
}
export class StoreCouponDto {
  @IsCode() code: string;
  @IsMobile() mobile: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique((l: QtyLineDto) => l.itemId) @ValidateNested({ each: true }) @Type(() => QtyLineDto) lines: QtyLineDto[];
}
export class OrderStatusDto { @IsIn(['ACCEPTED', 'READY', 'DONE', 'REJECTED']) status: string }
export class StoreBillDto {
  @IsBoolean() paid: boolean;
  @IsOptional() @IsIn(MODES) mode?: Mode;
}

export class EmployeeDto {
  @Trim() @IsString() @Length(1, 120) name: string;
  @IsOptional() @IsMobile() mobile?: string | null;
  @IsIn(['MONTHLY', 'DAILY']) salaryType: 'MONTHLY' | 'DAILY';
  @IsPaise() salaryPaise: number;
  @IsDay() joinedOn: string;
}
export class EmployeePatch extends PartialType(EmployeeDto) {}
export class MarkDto {
  @IsUUID() employeeId: string;
  /** null clears the mark. */
  @IsOptional() @IsIn(['PRESENT', 'ABSENT', 'HALF', 'LEAVE']) status?: 'PRESENT' | 'ABSENT' | 'HALF' | 'LEAVE' | null;
}
export class AttendanceDto {
  @IsDay() dayDate: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => MarkDto) marks: MarkDto[];
}
const IsClock = () => Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Times must look like 09:30' });
export class ShiftDto {
  @Trim() @IsString() @Length(1, 40) name: string;
  @IsClock() startsAt: string;
  @IsClock() endsAt: string;
}
class ShiftCellDto {
  @IsUUID() employeeId: string;
  @IsDay() dayDate: string;
  @IsOptional() @IsUUID() shiftId?: string | null;
}
export class ShiftPlanDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ShiftCellDto) cells: ShiftCellDto[] }
export class ClockDto {
  @IsUUID() employeeId: string;
  @IsIn(['IN', 'OUT']) what: 'IN' | 'OUT';
}
/** Corrects the times of one day. null clears a time. */
export class WorkTimesDto {
  @IsUUID() employeeId: string;
  @IsDay() dayDate: string;
  @IsOptional() @IsClock() in?: string | null;
  @IsOptional() @IsClock() out?: string | null;
}
export class StaffPayDto {
  @IsOptional() @IsUUID() clientId?: string;
  @IsIn(['SALARY', 'ADVANCE', 'BONUS', 'DEDUCTION']) kind: 'SALARY' | 'ADVANCE' | 'BONUS' | 'DEDUCTION';
  @IsPaise(1) amountPaise: number;
  @IsOptional() @IsIn(MODES) mode?: Mode;
  @IsDay() payDate: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(300) note?: string | null;
}

// ── Business card ──
export const CARD_DESIGNS = ['PLAIN', 'BAND', 'FULL', 'TOP', 'CORNER', 'FRAME', 'STRIPE', 'PAPER'] as const;
export type CardDesign = (typeof CARD_DESIGNS)[number];
export class CardDto {
  @IsIn(CARD_DESIGNS) design: CardDesign;
  @IsBillColor() color: string;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) person?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(60) role?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(80) tagline?: string | null;
  @IsIn(['NONE', 'UPI', 'CONTACT']) qr: 'NONE' | 'UPI' | 'CONTACT';
}
export class CardPdfDto extends PartialType(CardDto) {
  /** Ten cards on an A4 sheet instead of one. */
  @IsOptional() @IsBoolean() sheet?: boolean;
}

// ── Counting stock ──
export class CountDto {
  @IsOptional() @IsUUID() locationId?: string | null;
  @IsOptional() @TrimToNull() @IsString() @MaxLength(120) note?: string | null;
}
export class CountLineDto { @ValidateIf((d) => d.countedMilli !== null) @IsInt() @Min(0) @Max(MAX_QTY) countedMilli: number | null }

// ── Bills every month ──
export class BillRepeatDto {
  /** The bill to copy. */
  @IsUUID() billId: string;
  @IsDay() nextOn: string;
  /** Days the customer has to pay. null: no due date. */
  @IsOptional() @IsInt() @Min(0) @Max(90) payWithin?: number | null;
  /** Off: the shop is told on the day and makes the bill itself. */
  @IsBoolean() auto: boolean;
}
export class BillRepeatPatch extends PartialType(BillRepeatDto) {}
/** Says which month is meant, so tapping twice never makes two. */
export class DueOnDto { @IsDay() dueOn: string }

// ── Searching lists ──
export class SearchQuery extends PageQuery { @IsOptional() @IsString() @MaxLength(60) q?: string }
export class CountItemsQuery extends SearchQuery { @IsOptional() @IsIn(['all', 'left', 'done', 'differ']) show?: 'all' | 'left' | 'done' | 'differ' }
export class OldBillsQuery extends SearchQuery {
  @IsOptional() @IsUUID() partyId?: string;
  @IsOptional() @IsIn(['SALE', 'PURCHASE']) kind?: 'SALE' | 'PURCHASE';
}
/** Sent beside a file, so everything in it is text. */
export class ImportDto {
  @IsOptional() @IsString() @MaxLength(2000) columns?: string;
  @IsOptional() @IsIn(['true', 'false']) save?: string;
  @IsOptional() @IsIn(['SALE', 'PURCHASE']) type?: 'SALE' | 'PURCHASE';
}
export class MonthQuery { @Matches(/^20\d{2}-(0[1-9]|1[0-2])$/, { message: 'Choose a month' }) month: string }
export class PrintQuery { @IsOptional() @IsIn(['58', '80'], { message: 'Choose 58 or 80 mm paper' }) roll?: string }
