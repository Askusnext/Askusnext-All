import { BadRequestException } from '@nestjs/common';

/** The policy the insurer actually issued: filled in when the work is done, and needed before an insurance item can close. */
export interface NewPolicy {
  insurer?: string;
  policyNumber?: string;
  coverType?: string;
  startDate?: string;
  expiryDate?: string;
  idv?: number;
  ncbPercent?: number;
  netPremium?: number;
  gst?: number;
  totalPremium?: number;
  internalNotes?: string;
}

const TEXT = { insurer: 'Insurer', policyNumber: 'Policy number', coverType: 'Cover type' } as const;
const NOTES_MAX = 1000;
const DATES = { startDate: 'Start date', expiryDate: 'Expiry date' } as const;
const MONEY = { idv: 'IDV', netPremium: 'Net premium', gst: 'GST', totalPremium: 'Total premium' } as const;
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().startsWith(v);

/** Cleans what the client sent. Saving may leave fields empty; closing is what insists on all of them. */
export function parseNewPolicy(input: unknown): NewPolicy | null {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('New policy details are not valid.');
  const src = input as Record<string, unknown>;
  const out: NewPolicy = {};
  for (const k of Object.keys(TEXT) as (keyof typeof TEXT)[]) {
    const v = typeof src[k] === 'string' ? (src[k] as string).trim() : '';
    if (v) out[k] = v.slice(0, 80);
  }
  const notes = typeof src.internalNotes === 'string' ? src.internalNotes.trim() : '';
  if (notes) out.internalNotes = notes.slice(0, NOTES_MAX);
  for (const k of Object.keys(DATES) as (keyof typeof DATES)[]) {
    const v = typeof src[k] === 'string' ? (src[k] as string).slice(0, 10) : '';
    if (v) {
      if (!isDate(v)) throw new BadRequestException(`${DATES[k]} is not a valid date.`);
      out[k] = v;
    }
  }
  for (const k of [...Object.keys(MONEY), 'ncbPercent'] as (keyof typeof MONEY | 'ncbPercent')[]) {
    const raw = src[k];
    if (raw === '' || raw == null) continue;
    const n = Number(raw);
    const max = k === 'ncbPercent' ? 100 : 100_000_000;
    if (!Number.isFinite(n) || n < 0 || n > max) throw new BadRequestException(`${k === 'ncbPercent' ? 'NCB %' : MONEY[k]} is not valid.`);
    out[k] = n;
  }
  if (out.startDate && out.expiryDate && out.expiryDate <= out.startDate) throw new BadRequestException('The expiry date must be after the start date.');
  return out;
}

/** What is still empty. Third Party has no IDV, so it is not asked for. */
export function missingNewPolicy(p: NewPolicy | null | undefined): string[] {
  const v = p ?? {};
  const miss: string[] = [];
  for (const [k, label] of Object.entries({ ...TEXT, ...DATES })) if (!(v as Record<string, unknown>)[k]) miss.push(label);
  for (const [k, label] of Object.entries(MONEY)) {
    if (k === 'idv' && v.coverType === 'Third Party') continue;
    if ((v as Record<string, unknown>)[k] == null) miss.push(label);
  }
  if (v.ncbPercent == null) miss.push('NCB %');
  if (!v.internalNotes?.trim()) miss.push('Internal notes');
  return miss;
}
