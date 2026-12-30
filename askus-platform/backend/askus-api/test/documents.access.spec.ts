import { canEditDocument, canManageDocuments, canUseDocuments, docRole, documentRights } from '../src/documents/documents.access';
import { join } from 'path';
import { tmpdir } from 'os';
import { rmSync } from 'fs';
import ExcelJS from 'exceljs';
import { cleanHtml, detectFileType, excelToHtml, MAX_DIRECT_VIDEO_BYTES, parseRange, textToHtml } from '../src/documents/documents.files';
import { Role } from '../src/common/roles';

const u = (role: Role, id = 'me') => ({ id, roles: [role] });

describe('who may use the staff Documents library', () => {
  it('only Employees, Admins and Super Admins get in', () => {
    expect(canUseDocuments(u(Role.Employee))).toBe(true);
    expect(canUseDocuments(u(Role.Admin))).toBe(true);
    expect(canUseDocuments(u(Role.SuperAdmin))).toBe(true);
    for (const r of [Role.Agent, Role.Customer, Role.TaxiAdmin, Role.InsuranceAdmin, Role.LoansAdmin, Role.OrganicAdmin]) {
      expect({ r, ok: canUseDocuments(u(r)) }).toEqual({ r, ok: false });
    }
    expect(canUseDocuments(null)).toBe(false);
    expect(canUseDocuments({ roles: [] })).toBe(false);
  });

  it('a customer who is also an Employee is treated as the Employee', () => {
    expect(docRole({ roles: [Role.Customer, Role.Employee] })).toBe('Employee');
  });

  it('delete, download and copy are for Admin and Super Admin only', () => {
    expect(canManageDocuments(u(Role.Employee))).toBe(false);
    expect(canManageDocuments(u(Role.Admin))).toBe(true);
    expect(canManageDocuments(u(Role.SuperAdmin))).toBe(true);
    expect(documentRights(u(Role.Employee), 'me')).toEqual({ canEdit: true, canDelete: false, canDownload: false, canCopy: false });
    expect(documentRights(u(Role.Admin), 'someone-else')).toEqual({ canEdit: true, canDelete: true, canDownload: true, canCopy: true });
  });

  it('an Employee edits only what they created; Admins edit anything', () => {
    expect(canEditDocument(u(Role.Employee, 'a'), 'a')).toBe(true);
    expect(canEditDocument(u(Role.Employee, 'a'), 'b')).toBe(false);
    expect(canEditDocument(u(Role.Admin, 'a'), 'b')).toBe(true);
    expect(canEditDocument(u(Role.SuperAdmin, 'a'), 'b')).toBe(true);
    // An Agent cannot edit even something with their own id on it.
    expect(canEditDocument(u(Role.Agent, 'a'), 'a')).toBe(false);
  });
});

describe('document files', () => {
  const pdf = Buffer.from('%PDF-1.4\n');
  const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]);
  const mp4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);

  it('accepts PDF, Word, Excel and video, checking the content and the size', () => {
    expect(detectFileType('Guide.PDF', pdf, 100).kind).toBe('file');
    expect(detectFileType('a.docx', zip, 100).ext).toBe('docx');
    expect(detectFileType('rates.XLSX', zip, 100)).toMatchObject({ ext: 'xlsx', kind: 'file' });
    expect(detectFileType('old.xls', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 100).kind).toBe('file');
    expect(() => detectFileType('fake.xlsx', pdf, 100)).toThrow('does not match');
    expect(detectFileType('clip.mp4', mp4, 100).kind).toBe('video');
    expect(() => detectFileType('fake.pdf', zip, 100)).toThrow('does not match');
    expect(() => detectFileType('run.exe', pdf, 100)).toThrow('Only PDF');
    expect(() => detectFileType('big.pdf', pdf, 51 * 1024 * 1024)).toThrow('larger than 50 MB');
    expect(detectFileType('big.mp4', mp4, 400 * 1024 * 1024).kind).toBe('video');
  });

  it('shows the visible sheets of an Excel file as plain tables', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Rates');
    ws.addRow(['Insurer', 'Share', 'From', 'Total', 'Secret']);
    ws.addRow(['<b>Digit</b>', 0.125, new Date('2026-12-30T00:00:00Z'), { formula: '1+2', result: 3 }, 'hidden column']);
    ws.getCell('B2').numFmt = '0.00%';
    ws.getColumn(5).hidden = true;
    wb.addWorksheet('Private', { state: 'hidden' }).addRow(['hidden sheet']);
    const path = join(tmpdir(), `askus-excel-${process.pid}.xlsx`);
    await wb.xlsx.writeFile(path);
    try {
      const html = await excelToHtml(path, 'xlsx', 1000);
      expect(html).toContain('<h3>Rates</h3>');
      expect(html).toContain('<tr><td>&lt;b&gt;Digit&lt;/b&gt;</td><td>12.5%</td><td>30/12/2026</td><td>3</td></tr>');
      expect(html).not.toMatch(/hidden|Private|Secret/);
      expect(await excelToHtml(path, 'xlsx', 11 * 1024 * 1024)).toBeNull();
      expect(await excelToHtml(path, 'xls', 1000)).toBeNull();
    } finally { rmSync(path, { force: true }); }
  });

  it('cleans Word HTML: no scripts, handlers or javascript links', () => {
    const html = cleanHtml('<p onclick="x()">Hi</p><script>alert(1)</script><a href="javascript:alert(1)">x</a><a href="https://askus.in">ok</a>');
    expect(html).toBe('<p>Hi</p><a>x</a><a href="https://askus.in">ok</a>');
    expect(textToHtml('a <b>\nb\n\nc')).toBe('<p>a &lt;b&gt;<br>b</p>\n<p>c</p>');
  });

  it('reads video byte ranges', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe(false);
    expect(parseRange('bytes=5-1', 100)).toBe(false);
    expect(parseRange('items=0-1', 100)).toBe(false);
  });
});

describe('a large video sent straight to storage', () => {
  const head = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(4)]);
  const GB = 1024 ** 3;
  it('may be bigger than one that passes through the server, up to the direct limit', () => {
    expect(() => detectFileType('a.mp4', head, 2 * GB)).toThrow(/larger than 500 MB/);
    expect(detectFileType('a.mp4', head, 2 * GB, 4 * GB)).toMatchObject({ kind: 'video', ext: 'mp4' });
    expect(detectFileType('a.mp4', head, 4.9 * GB, MAX_DIRECT_VIDEO_BYTES)).toMatchObject({ kind: 'video' });
    expect(() => detectFileType('a.mp4', head, 5 * GB, MAX_DIRECT_VIDEO_BYTES)).toThrow(/larger than/);
  });
});
