import { BadRequestException } from '@nestjs/common';
import { EXCEL_TYPES } from '../common/excel';

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

interface ReceiptType {
  mime: string;
  /** Checks the first bytes, so a renamed file of another type is refused. */
  magic: (b: Buffer) => boolean;
}

const RECEIPT_TYPES: Record<string, ReceiptType> = {
  pdf: { mime: 'application/pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  jpg: { mime: 'image/jpeg', magic: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  jpeg: { mime: 'image/jpeg', magic: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  png: { mime: 'image/png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  webp: { mime: 'image/webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  ...EXCEL_TYPES,
};

export const RECEIPT_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.xls,.xlsx';

/** Works out the type from the name and checks the content really is that type. */
export function detectReceiptType(fileName: string, head: Buffer, size: number) {
  const ext = (fileName.split('.').pop() ?? '').toLowerCase();
  const type = RECEIPT_TYPES[ext];
  if (!type) throw new BadRequestException('Only PDF, JPG, PNG, WEBP and Excel receipts can be attached.');
  if (!type.magic(head)) throw new BadRequestException('The file content does not match its type.');
  if (size > MAX_RECEIPT_BYTES) throw new BadRequestException(`The receipt is larger than ${MAX_RECEIPT_BYTES / 1024 / 1024} MB.`);
  return { ext: ext === 'jpeg' ? 'jpg' : ext, ...type };
}
