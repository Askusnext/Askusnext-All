import { STAFF_KEYS, authFileUrl } from './session';

/** Downloads a month's work items as an Excel file. Admins only. */
export async function downloadWorkItemsExcel(month: string) {
  const url = await authFileUrl(STAFF_KEYS, `/reports/work-items.xlsx?month=${month}`);
  const a = document.createElement('a');
  a.href = url;
  a.download = `work-items-${month}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
