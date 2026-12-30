import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsInt, Matches, Max, Min, ValidateBy } from 'class-validator';

/** Largest single amount accepted: ₹100 crore. Keeps every sum far inside JavaScript's exact integer range. */
export const MAX_PAISE = 100_00_00_000_00;

/** Today in India as YYYY-MM-DD, wherever the server runs. */
export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The same day some months later, or that month's last day when it is shorter. */
export const monthDay = (day: string, months: number, dayOfMonth = Number(day.slice(8))) => {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(dayOfMonth, last))).toISOString().slice(0, 10);
};

const isDay = (v: unknown) => {
  if (typeof v !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

export const IsDay = () => ValidateBy({ name: 'isDay', validator: { validate: isDay, defaultMessage: (a) => `${a?.property} must be a date like 2026-04-30` } });

export const IsPaise = (min = 0) => applyDecorators(IsInt(), Min(min), Max(MAX_PAISE));

export const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
/** Trims, and turns an emptied text box into null so the stored value is cleared. */
export const TrimToNull = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value));

/** 98765 43210, 09876543210, +91 98765-43210 -> +919876543210. Anything else is returned unchanged and fails validation. */
export const normalizeMobile = (v: unknown) => {
  if (typeof v !== 'string') return v;
  const digits = v.replace(/[\s()-]/g, '').replace(/^\+?91(?=[6-9]\d{9}$)/, '').replace(/^0(?=[6-9]\d{9}$)/, '');
  if (digits === '') return null;
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : v;
};
export const IsMobile = () =>
  applyDecorators(
    Transform(({ value }) => normalizeMobile(value)),
    Matches(/^\+91[6-9]\d{9}$/, { message: 'Enter a valid 10-digit mobile number' }),
  );
export const IsGstin = () =>
  applyDecorators(
    Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value)),
    Matches(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, { message: 'Enter a valid 15-character GSTIN' }),
  );

/** ₹1,23,456.50 with Indian digit grouping. */
export const rupees = (paise: number) =>
  `${paise < 0 ? '-' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const niceDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
