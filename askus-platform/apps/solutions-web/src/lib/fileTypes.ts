/** Excel may be uploaded wherever a picture or PDF may. The server checks every file again. */
const EXT_MIME: Record<string, string> = {
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export const EXCEL_ACCEPT = '.xls,.xlsx';
export const EXCEL_TYPES = [EXT_MIME.xls, EXT_MIME.xlsx];

const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();

export const isExcelName = (name: string) => ['xls', 'xlsx'].includes(extOf(name));

/**
 * The content type to go by. Office files are told by their name: a computer without Office gives them no type at all,
 * and one with it calls a .csv an Excel file.
 */
export function fileMime(file: Pick<File, 'name' | 'type'>): string {
  const known = EXT_MIME[extOf(file.name)];
  if (known) return known;
  return EXCEL_TYPES.includes(file.type) ? '' : file.type;
}

/** Shows a picture or PDF in a new tab. A browser cannot show Excel, so that is downloaded under its own name. */
export function openLocalFile(url: string, fileName: string) {
  if (!isExcelName(fileName)) { window.open(url, '_blank', 'noopener'); return; }
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
}
