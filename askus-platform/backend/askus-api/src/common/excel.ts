/** Excel files, which may be uploaded wherever a picture or PDF may. */
export const XLS_MIME = 'application/vnd.ms-excel';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** By extension: the content type, and a check of the first bytes so a renamed file of another type is refused. */
export const EXCEL_TYPES = {
  xls: { mime: XLS_MIME, magic: (b: Buffer) => b.subarray(0, 8).equals(OLE) },
  xlsx: { mime: XLSX_MIME, magic: (b: Buffer) => b.subarray(0, 4).equals(ZIP) },
};

/** By content type, for the uploads that are signed by type. */
export const EXCEL_EXT: Record<string, string> = { [XLS_MIME]: 'xls', [XLSX_MIME]: 'xlsx' };
