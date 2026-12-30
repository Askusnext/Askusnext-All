import { ATTACHMENT_TYPES, attachmentRule } from '../src/chat/chat.access';
import { XLSX_MIME, XLS_MIME } from '../src/common/excel';
import { DocumentsStorage } from '../src/documents/documents.storage';
import { LoansFilesService } from '../src/loans/loans-files.service';
import { detectReceiptType } from '../src/petty-cash/petty-cash.files';
import { PettyCashStorage } from '../src/petty-cash/petty-cash.storage';
import { sniffType } from '../src/solutions/leads-crypto';

const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(16)]);
const xls = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(16)]);
const program = Buffer.from('MZ this is really a program');
const id = '11111111-1111-4111-8111-111111111111';
const r2 = { configured: true, signUpload: (key: string) => `https://r2/${key}`, signDownload: (key: string) => `https://r2/${key}` } as any;

describe('Excel is accepted wherever a picture is', () => {
  it('lead documents: by name and content, never a renamed file', () => {
    expect(sniffType(xlsx, 'Rates.XLSX')).toEqual({ mime: XLSX_MIME, ext: '.xlsx' });
    expect(sniffType(xls, 'rates.xls')).toEqual({ mime: XLS_MIME, ext: '.xls' });
    expect(sniffType(program, 'rates.xlsx')).toBeNull();
    expect(sniffType(xlsx, 'bundle.zip')).toBeNull();
    expect(sniffType(xls, 'setup.msi')).toBeNull();
  });

  it('petty cash receipts', () => {
    expect(detectReceiptType('bill.xlsx', xlsx, 100)).toMatchObject({ ext: 'xlsx', mime: XLSX_MIME });
    expect(detectReceiptType('bill.xls', xls, 100)).toMatchObject({ ext: 'xls', mime: XLS_MIME });
    expect(() => detectReceiptType('bill.xlsx', program, 100)).toThrow('does not match');
  });

  it('team chat', () => {
    expect(attachmentRule(XLSX_MIME, 1000)).toHaveProperty('rule');
    expect(attachmentRule(XLS_MIME, 1000)).toHaveProperty('rule');
    expect(ATTACHMENT_TYPES[XLSX_MIME].kind).toBe('file');
  });

  it('loan documents', async () => {
    const put = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as Response);
    try {
      const files = new LoansFilesService(r2);
      const saved = await files.save(id, id, 'bank_statement', { buffer: xlsx, originalname: 'statement.xlsx', size: xlsx.length });
      expect(saved).toMatchObject({ mimeType: XLSX_MIME, fileFormat: 'xlsx' });
      expect(files.parseKey(saved.storageKey).ext).toBe('xlsx'); // it can be opened again
      await expect(files.save(id, id, 'bank_statement', { buffer: program, originalname: 'statement.xlsx', size: program.length })).rejects.toThrow('does not match');
    } finally {
      put.mockRestore();
    }
  });

  it('the storage of Documents and petty cash takes the names Excel files are given', async () => {
    for (const ext of ['xls', 'xlsx']) {
      expect(new DocumentsStorage(r2).directUploadUrl(`doc-library/${id}/${id}.${ext}`, XLSX_MIME, 10)).toContain(ext);
    }
    expect(() => new DocumentsStorage(r2).directUploadUrl(`doc-library/${id}/${id}.exe`, 'x', 10)).toThrow('Invalid storage key');
    const get = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 500 } as Response);
    try {
      await expect(new PettyCashStorage(r2).read(`petty-cash/${id}/${id}.xlsx`, 'bill.xlsx')).rejects.toThrow('could not be read'); // past the name check
      await expect(new PettyCashStorage(r2).read(`petty-cash/${id}/${id}.exe`, 'bill.exe')).rejects.toThrow('not found');
    } finally {
      get.mockRestore();
    }
  });
});
