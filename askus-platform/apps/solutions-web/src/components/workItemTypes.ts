import type { TicketType } from '../types';

/** The kinds of work item that can be created. Older kinds (such as O2 Taxi) can still be viewed and edited. */
export const WORK_ITEM_TYPES: { value: TicketType; label: string }[] = [
  // The stored value stays 'Insurance': renewals and expiry tracking work on these.
  { value: 'Insurance', label: 'Current Insurance' },
  { value: 'NewInsurance', label: 'New Insurance' },
  { value: 'Loans', label: 'Loans' },
  { value: 'DailyActivity', label: 'Daily Activity' },
  { value: 'General', label: 'General' },
  { value: 'Support', label: 'Support' },
];

export const typeLabel = (type?: string) =>
  WORK_ITEM_TYPES.find((t) => t.value === type)?.label ?? (type === 'O2Taxi' ? 'O2 Taxi' : type ?? '');
