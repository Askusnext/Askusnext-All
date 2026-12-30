import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { DocItemKind } from './documents.entities';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
/** Largest video that may pass through this server. */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
/** Largest video the browser may send straight to storage: R2's ceiling for a single upload, 5 GiB less 5 MiB. */
export const MAX_DIRECT_VIDEO_BYTES = 5 * 1024 * 1024 * 1024 - 5 * 1024 * 1024;

interface FileType {
  kind: Exclude<DocItemKind, 'note'>;
  mime: string;
  /** Checks the first bytes, so a renamed file of another type is refused. */
  magic: (b: Buffer) => boolean;
}

const zip = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
const ole = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
const ftyp = (b: Buffer) => b.subarray(4, 8).toString('latin1') === 'ftyp';

export const FILE_TYPES: Record<string, FileType> = {
  pdf: { kind: 'file', mime: 'application/pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  docx: { kind: 'file', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: zip },
  doc: { kind: 'file', mime: 'application/msword', magic: ole },
  xlsx: { kind: 'file', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', magic: zip },
  xls: { kind: 'file', mime: 'application/vnd.ms-excel', magic: ole },
  mp4: { kind: 'video', mime: 'video/mp4', magic: ftyp },
  mov: { kind: 'video', mime: 'video/quicktime', magic: ftyp },
  webm: { kind: 'video', mime: 'video/webm', magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
};

export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES);

/** Works out the type from the name and checks the content really is that type. */
export function detectFileType(fileName: string, head: Buffer, size: number, maxVideo = MAX_VIDEO_BYTES) {
  const ext = (fileName.split('.').pop() ?? '').toLowerCase();
  const type = FILE_TYPES[ext];
  if (!type) throw new BadRequestException('Only PDF, Word (.doc, .docx), Excel (.xls, .xlsx) and video (.mp4, .webm, .mov) files can be added.');
  if (!type.magic(head)) throw new BadRequestException('The file content does not match its type.');
  const max = type.kind === 'video' ? maxVideo : MAX_DOCUMENT_BYTES;
  if (size > max) throw new BadRequestException(`The file is larger than ${max / 1024 / 1024} MB.`);
  return { ext, ...type };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text (a note or an old .doc file) as safe paragraphs. */
export const textToHtml = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\r?\n/g, '<br>')}</p>`)
    .join('\n');

/**
 * Mammoth only writes a small, fixed set of tags, but links come from the document: keep web and mail links, drop
 * anything else (javascript: and the like), and strip any event handler or script for good measure.
 */
export function cleanHtml(html: string) {
  return html
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\shref\s*=\s*("([^"]*)"|'([^']*)')/gi, (all, _q, d, s) => (/^(https?:|mailto:|#)/i.test((d ?? s ?? '').trim()) ? all : ''))
    .replace(/\ssrc\s*=\s*("([^"]*)"|'([^']*)')/gi, (all, _q, d, s) => (/^data:image\/(png|jpe?g|gif|webp);/i.test((d ?? s ?? '').trim()) ? all : ''));
}

/** Read-only HTML of a Word file, made once when it is uploaded. Null when the file cannot be read. */
export async function wordToHtml(path: string, ext: 'doc' | 'docx'): Promise<string | null> {
  try {
    if (ext === 'docx') {
      const mammoth = await import('mammoth');
      const { value } = await mammoth.convertToHtml({ path });
      return cleanHtml(value);
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const WordExtractor = require('word-extractor');
    const doc = await new WordExtractor().extract(path);
    return textToHtml(String(doc.getBody() ?? ''));
  } catch {
    return null;
  }
}

/** The preview shows this much of a workbook; the file itself is kept whole. */
const PREVIEW_SHEETS = 20;
const PREVIEW_ROWS = 1000;
const PREVIEW_COLUMNS = 50;
/** A bigger workbook is stored without a preview: reading it could use up the server's memory. */
const MAX_PREVIEW_XLSX_BYTES = 10 * 1024 * 1024;

/** What a cell shows, as plain text: a formula's result, a date as dd/mm/yyyy. */
function cellText(value: unknown, numFmt?: string): string {
  if (value == null) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10).split('-').reverse().join('/');
  if (typeof value === 'number') return /%/.test(numFmt ?? '') ? `${Number((value * 100).toFixed(2))}%` : String(Number(value.toFixed(6)));
  if (typeof value !== 'object') return String(value);
  const v = value as { richText?: { text: string }[]; formula?: string; sharedFormula?: string; result?: unknown; text?: unknown; error?: string };
  if (v.richText) return v.richText.map((t) => t.text).join('');
  if (v.formula || v.sharedFormula) return cellText(v.result, numFmt);
  return v.error ?? cellText(v.text);
}

/** Read-only tables of an Excel file's visible sheets, made once when it is uploaded. Null when it cannot be read (and for the old .xls). */
export async function excelToHtml(path: string, ext: 'xls' | 'xlsx', size: number): Promise<string | null> {
  if (ext !== 'xlsx' || size > MAX_PREVIEW_XLSX_BYTES) return null;
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path);
    const visible = wb.worksheets.filter((ws) => ws.state === 'visible');
    const parts = visible.slice(0, PREVIEW_SHEETS).map((ws) => {
      const columns = Array.from({ length: Math.min(ws.columnCount, PREVIEW_COLUMNS) }, (_, i) => i + 1).filter((c) => !ws.getColumn(c).hidden);
      const rows: string[] = [];
      for (let n = 1; n <= Math.min(ws.rowCount, PREVIEW_ROWS); n += 1) {
        const row = ws.getRow(n);
        if (row.hidden) continue;
        const cells = columns.map((c) => {
          const cell = row.getCell(c);
          // A merged area shows its text once, in its first cell.
          return cell.isMerged && cell.master !== cell ? '' : cellText(cell.value, cell.numFmt);
        });
        if (cells.some(Boolean)) rows.push(`<tr>${cells.map((t) => `<td>${escapeHtml(t)}</td>`).join('')}</tr>`);
      }
      const cut = ws.rowCount > PREVIEW_ROWS || ws.columnCount > PREVIEW_COLUMNS;
      return `<h3>${escapeHtml(ws.name)}</h3>${rows.length ? `<div class="docs-sheet"><table><tbody>${rows.join('')}</tbody></table></div>` : '<p>This sheet is empty.</p>'}`
        + (cut ? `<p>Only the first ${PREVIEW_ROWS} rows and ${PREVIEW_COLUMNS} columns are shown here.</p>` : '');
    });
    if (visible.length > PREVIEW_SHEETS) parts.push(`<p>Only the first ${PREVIEW_SHEETS} sheets are shown here.</p>`);
    return parts.join('\n') || null;
  } catch {
    return null;
  }
}

/** A single "bytes=start-end" range against a file of `size` bytes; null for "the whole file", false if unusable. */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | false {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return false;
  let start: number;
  let end: number;
  if (!m[1]) {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  if (start > end || start >= size) return false;
  return { start, end };
}
