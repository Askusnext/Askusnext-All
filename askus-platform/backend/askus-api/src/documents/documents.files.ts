import { BadRequestException } from '@nestjs/common';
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
  mp4: { kind: 'video', mime: 'video/mp4', magic: ftyp },
  mov: { kind: 'video', mime: 'video/quicktime', magic: ftyp },
  webm: { kind: 'video', mime: 'video/webm', magic: (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
};

export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES);

/** Works out the type from the name and checks the content really is that type. */
export function detectFileType(fileName: string, head: Buffer, size: number, maxVideo = MAX_VIDEO_BYTES) {
  const ext = (fileName.split('.').pop() ?? '').toLowerCase();
  const type = FILE_TYPES[ext];
  if (!type) throw new BadRequestException('Only PDF, Word (.doc, .docx) and video (.mp4, .webm, .mov) files can be added.');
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
