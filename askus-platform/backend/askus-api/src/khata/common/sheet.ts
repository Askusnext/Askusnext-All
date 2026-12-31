import { BadRequestException } from '@nestjs/common';
import { inflateRawSync } from 'zlib';

export const MAX_SHEET_MB = 5;
const MAX_ROWS = 20_001, MAX_COLS = 60, MAX_OPEN = 40 * 1024 * 1024;
const BROKEN = 'This file could not be read. Open it in Excel, save it again as .xlsx or .csv, and choose that';

/** `at` is the row's number in the file, counted from 1, so a person can find it. */
export interface SheetRow { at: number; cells: string[] }

/** Reads the first sheet of a CSV or Excel file as plain text, dates as 2026-04-30. Nothing in the file is ever run: formulas give the result that was saved with them. */
export function readSheet(file?: Buffer): SheetRow[] {
  if (!file?.length) throw new BadRequestException('Choose a file');
  if (file.length > MAX_SHEET_MB * 1024 * 1024) throw new BadRequestException(`Choose a file up to ${MAX_SHEET_MB} MB`);
  if (file.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) throw new BadRequestException('This is an old Excel file (.xls). Open it in Excel, choose Save as, and pick .xlsx or .csv');
  const rows = file.subarray(0, 2).toString('latin1') === 'PK' ? readXlsx(file) : readCsv(file);
  return rows.map((r, i) => ({ at: i + 1, cells: Array.from(r ?? [], (v) => (v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim()) })).filter((r) => r.cells.some(Boolean));
}

function readCsv(file: Buffer): string[][] {
  const s = (file[0] === 0xff && file[1] === 0xfe ? file.toString('utf16le') : file.toString('utf8')).replace(/^\ufeff/, '');
  if (s.includes('\u0000')) throw new BadRequestException(BROKEN);
  const top = s.slice(0, 4000), mark = [',', ';', '\t', '|'].map((d) => [d, top.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const end = () => { if (row.length < MAX_COLS) row.push(cell); cell = ''; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch !== '"') cell += ch; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"' && !cell) quoted = true;
    else if (ch === mark) end();
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; end(); rows.push(row); row = []; if (rows.length >= MAX_ROWS) return rows; }
    else cell += ch;
  }
  if (cell || row.length) { end(); rows.push(row); }
  return rows;
}

/** The files inside a zip, by the list at its end. A file that says it is small but opens huge is refused. */
function unzip(b: Buffer) {
  let at = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (b.readUInt32LE(i) === 0x06054b50) { at = i; break; }
  if (at < 0) throw new BadRequestException(BROKEN);
  const files = new Map<string, () => string>();
  let left = MAX_OPEN;
  for (let n = b.readUInt16LE(at + 10), p = b.readUInt32LE(at + 16); n > 0; n--) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new BadRequestException(BROKEN);
    const how = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), name = b.readUInt16LE(p + 28), head = b.readUInt32LE(p + 42);
    files.set(b.toString('utf8', p + 46, p + 46 + name), () => {
      const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), raw = b.subarray(from, from + size);
      if (how !== 0 && how !== 8) throw new BadRequestException(BROKEN);
      const out = how ? inflateRawSync(raw, { maxOutputLength: left }) : raw;
      left -= out.length;
      return out.toString('utf8');
    });
    p += 46 + name + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return files;
}
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(lt|gt|amp|quot|apos));/gi, (_, x, d, n) => (n ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase() as 'lt'] : String.fromCodePoint(Math.min(0x10ffff, x ? parseInt(x, 16) : Number(d)))));
const attr = (tag: string, name: string) => new RegExp(`\\s(?:\\w+:)?${name}="([^"]*)"`).exec(tag)?.[1];

/** Goes through an XML file once, from start to end. However the file is made, it cannot take longer than its size. */
function walk(xml: string, on: { open?: (name: string, tag: string) => void; text?: (s: string) => void; close?: (name: string) => boolean | void }) {
  for (let i = 0; ;) {
    const a = xml.indexOf('<', i);
    if (a < 0) return;
    if (a > i) on.text?.(xml.slice(i, a));
    const long = xml.startsWith('<!--', a) ? '-->' : xml.startsWith('<![CDATA[', a) ? ']]>' : '>', b = xml.indexOf(long, a);
    if (b < 0) return;
    i = b + long.length;
    if (long === ']]>') on.text?.(xml.slice(a + 9, b).replace(/&/g, '&amp;'));
    if (long !== '>') continue;
    const tag = xml.slice(a + 1, b), name = /^\/?(?:[\w.-]+:)?([\w.-]+)/.exec(tag)?.[1];
    if (!name) continue;
    if (tag[0] !== '/') on.open?.(name, tag);
    if ((tag[0] === '/' || tag.endsWith('/')) && on.close?.(name)) return;
  }
}

function readXlsx(b: Buffer): string[][] {
  try {
    const files = unzip(b), open = (n: string) => files.get(n)?.() ?? '';
    let rid: string | undefined, start = Date.UTC(1899, 11, 30), target = '';
    walk(open('xl/workbook.xml'), { open: (n, t) => { if (n === 'sheet') rid ??= attr(t, 'id'); if (n === 'workbookPr' && /date1904="(?:1|true)"/.test(t)) start = Date.UTC(1904, 0, 1); } });
    walk(open('xl/_rels/workbook.xml.rels'), { open: (n, t) => { if (n === 'Relationship' && attr(t, 'Id') === rid) target = attr(t, 'Target') ?? ''; } });
    target ||= 'worksheets/sheet1.xml';
    const sheet = open(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (!sheet) throw new BadRequestException(BROKEN);

    // Words are kept once and pointed at. How they sound in Japanese (rPh) is left out.
    const shared: string[] = [];
    let said = '', inText = false, sound = false;
    walk(open('xl/sharedStrings.xml'), {
      open: (n) => { if (n === 'si') said = ''; if (n === 't') inText = true; if (n === 'rPh') sound = true; },
      text: (s) => { if (inText && !sound) said += plain(s); },
      close: (n) => { if (n === 't') inText = false; if (n === 'rPh') sound = false; if (n === 'si') shared.push(said); },
    });
    // Excel keeps a date as a number. Only its style says that it is one.
    const own = new Map<number, string>(), dates: boolean[] = [];
    let styles = false;
    walk(open('xl/styles.xml'), {
      open: (n, t) => {
        if (n === 'numFmt') own.set(Number(attr(t, 'numFmtId')), plain(attr(t, 'formatCode') ?? '').slice(0, 200));
        if (n === 'cellXfs') styles = true;
        if (n === 'xf' && styles) { const id = Number(attr(t, 'numFmtId')); dates.push((id >= 14 && id <= 22) || /[yd]/i.test((own.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))); }
      },
      close: (n) => { if (n === 'cellXfs') styles = false; },
    });

    const rows: string[][] = [];
    let row: string[] = [], col = -1, tag = '', v = '', reading = false, at = 0;
    walk(sheet, {
      open: (n, t) => {
        // Excel leaves empty rows out of the file, but gives every row its number.
        if (n === 'row') { row = []; col = -1; const no = Number(attr(t, 'r')); at = no > at && no <= MAX_ROWS ? no : at + 1; }
        if (n === 'c') { tag = t; v = ''; const ref = /^[A-Z]{1,3}/.exec(attr(t, 'r') ?? '')?.[0]; col = ref ? [...ref].reduce((k, ch) => k * 26 + ch.charCodeAt(0) - 64, 0) - 1 : col + 1; }
        if (n === 'v' || n === 't') reading = true;
        if (n === 'rPh') sound = true;
      },
      text: (s) => { if (reading && !sound) v += plain(s); },
      close: (n) => {
        if (n === 'v' || n === 't') reading = false;
        if (n === 'rPh') sound = false;
        if (n === 'c' && v && col < MAX_COLS) {
          const kind = attr(tag, 't'), num = Number(v);
          while (row.length < col) row.push('');
          row[col] = kind === 's' ? shared[num] ?? '' : kind === 'e' ? '' : (kind && kind !== 'n') || Number.isNaN(num) ? v
            : dates[Number(attr(tag, 's') ?? 0)] && num > 0 && num < 80_000 ? new Date(start + Math.floor(num) * 86_400_000).toISOString().slice(0, 10) : String(Number(num.toPrecision(15)));
        }
        if (n === 'row') { rows[at - 1] = row; return at >= MAX_ROWS; }
      },
    });
    return rows;
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException(BROKEN);
  }
}
