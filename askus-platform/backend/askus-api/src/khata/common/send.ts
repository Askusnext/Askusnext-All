import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const BACKUP = 'application/octet-stream';
export const XML = 'application/xml';
const ENDING: Record<string, string> = { [XLSX]: 'xlsx', [BACKUP]: 'khata', [XML]: 'xml' };

/** Answers with a file to save. */
export function send(res: Response, data: Buffer, type: string, name: string) {
  res.set({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name.replace(/[^\w-]+/g, '-')}.${ENDING[type] ?? 'pdf'}"` });
  return new StreamableFile(data);
}
