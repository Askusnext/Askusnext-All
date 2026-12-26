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

/** What an Askus Partner may raise (the server allows the same): business for a customer. */
export const PARTNER_TYPES: TicketType[] = ['Insurance', 'Loans', 'CCBillPayment', 'CCSwipe'];

export const typeLabel = (type?: string) =>
  WORK_ITEM_TYPES.find((t) => t.value === type)?.label ?? (type === 'O2Taxi' ? 'O2 Taxi' : type === 'NewInsurance' ? 'New Insurance (old form)' : type ?? '');
