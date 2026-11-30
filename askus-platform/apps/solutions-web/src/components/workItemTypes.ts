import type { TicketType } from '../types';

/** The kinds of work item that can be created. Older kinds (such as O2 Taxi) can still be viewed and edited. */
export const WORK_ITEM_TYPES: { value: TicketType; label: string }[] = [
  { value: 'Insurance', label: 'Insurance' },
  { value: 'Loans', label: 'Loans' },
  { value: 'CCBillPayment', label: 'Credit Card Bill Payment' },
  { value: 'CCSwipe', label: 'Credit Card Swipe' },
  { value: 'DailyActivity', label: 'Daily Activity' },
  { value: 'General', label: 'General' },
  { value: 'Support', label: 'Support' },
];

export const typeLabel = (type?: string) =>
  WORK_ITEM_TYPES.find((t) => t.value === type)?.label ?? (type === 'O2Taxi' ? 'O2 Taxi' : type === 'NewInsurance' ? 'New Insurance (old form)' : type ?? '');
