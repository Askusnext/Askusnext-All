import { STAFF_KEYS, authFileUrl } from './session';

const FILES = { 'work-items': 'work-items', 'staff-work': 'work-report' } as const;
export type MonthlyReport = keyof typeof FILES;

/** Downloads a period's Excel file (see lib/period): its work items (Admins only), or what each person did (Admins get everyone, others themselves). */
export async function downloadMonthlyExcel(report: MonthlyReport, period: string) {
  const url = await authFileUrl(STAFF_KEYS, `/reports/${report}.xlsx?month=${period}`);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${FILES[report]}-${period}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
