/** Work that opens by itself on the 1st of every month, for a fixed run of months. No database needed here: pure rules. */
export interface RecurringTask {
  key: string;
  title: string;
  description: string;
  /** The staff member who gets it, found by first name among active staff. */
  assigneeFirstName: string;
  /** The first month it opens, as YYYY-MM, and how many months in a row. */
  firstMonth: string;
  months: number;
}

export const RECURRING_TASKS: RecurringTask[] = [
  {
    key: 'grid-update',
    title: 'Update insurer commission grids',
    description: 'Upload this month\'s commission grid (PDF or Excel) for each insurer, check the figures and publish them in Grid Details.',
    assigneeFirstName: 'Nivetha',
    firstMonth: '2027-01',
    months: 12,
  },
];

const monthIndex = (m: string) => { const [y, mo] = m.split('-').map(Number); return y * 12 + (mo - 1); };

/** The month (YYYY-MM) this task is due to open in on the given India-time day (YYYY-MM-DD), or null outside its run. */
export function dueMonth(task: Pick<RecurringTask, 'firstMonth' | 'months'>, today: string): string | null {
  const month = today.slice(0, 7);
  const n = monthIndex(month) - monthIndex(task.firstMonth);
  return n >= 0 && n < task.months ? month : null;
}

/** Stored on the ticket, so the same month never opens twice. */
export const recurringKey = (task: Pick<RecurringTask, 'key'>, month: string) => `${task.key}:${month}`;

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
