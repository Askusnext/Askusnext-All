import PDFDocument from 'pdfkit';
import { join } from 'path';

const BRAND = join(__dirname, '..', 'assets', 'branding');

export const COLORS = {
  navy: '#1a2b63', navyDeep: '#132150', teal: '#1f6f78', gold: '#ffb703', ink: '#1c2340', muted: '#5b647e',
  line: '#d7deee', panel: '#f3f6fb', panelStrong: '#e8edf8', amberBg: '#fff4e0', amberBorder: '#f3cf8f', amberText: '#8a5a00',
  negative: '#b42318',
};

// PDF base fonts have no ₹ glyph, so amounts print as "Rs.".
export const rupee = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;

/**
 * An A4 document on the Askus letterhead: every page gets the header and footer images, content goes between `top`
 * and `bottom`. Portrait pages have them full bleed; a landscape page is too short for that (they would leave room
 * for about one table row), so there they are capped in height and centred. `addPage` starts the next page, which
 * may be the other way round.
 */
export function letterheadPdf(landscape = false) {
  const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 0 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const place = (file: string, y: number, h: number) => {
    const w = h * (853 / (file === 'header.png' ? 188 : 230));
    doc.image(join(BRAND, file), (doc.page.width - w) / 2, y, { width: w, height: h });
  };
  const frame = (ls: boolean) => {
    const pageW = doc.page.width;
    const maxH = ls ? 78 : Infinity;
    const headerH = Math.min(pageW * (188 / 853), maxH);
    const footerH = Math.min(pageW * (230 / 853), maxH);
    place('header.png', 0, headerH);
    return { pageW, top: headerH, bottom: doc.page.height - footerH, footerH };
  };
  let cur = frame(landscape);
  const footer = () => place('footer.png', cur.bottom, cur.footerH);
  const addPage = (ls = false) => {
    footer();
    doc.addPage({ size: 'A4', layout: ls ? 'landscape' : 'portrait', margin: 0 });
    cur = frame(ls);
    return { pageW: cur.pageW, top: cur.top, bottom: cur.bottom };
  };
  const finish = () => {
    footer();
    doc.end();
    return done;
  };
  return { doc, pageW: cur.pageW, top: cur.top, bottom: cur.bottom, margin: 42, finish, addPage };
}

/** A centred navy pill title; returns the y just below it. */
export function titlePill(doc: PDFKit.PDFDocument, text: string, y: number) {
  doc.font('Helvetica-Bold').fontSize(11);
  const w = doc.widthOfString(text, { characterSpacing: 0.4 }) + 44;
  const h = 26;
  const x = (doc.page.width - w) / 2;
  doc.roundedRect(x, y, w, h, h / 2).fill(COLORS.navy);
  doc.fillColor('#fff').text(text, x, y + 8, { width: w, align: 'center', characterSpacing: 0.4 });
  return y + h;
}

/** Rows of label/value pairs in bordered cells; `widths` alternate label, value… A pair with an empty label is left blank. */
export function factsGrid(doc: PDFKit.PDFDocument, x0: number, y: number, widths: number[], rows: string[][], rowH = 24) {
  const { line, panel, teal, ink } = COLORS;
  doc.lineWidth(0.6);
  rows.forEach((row, i) => {
    const ry = y + i * rowH;
    let x = x0;
    row.forEach((cell, ci) => {
      const isLabel = ci % 2 === 0;
      const pairLabel = isLabel ? cell : row[ci - 1];
      if (!pairLabel) { x += widths[ci]; return; }
      if (isLabel) doc.rect(x, ry, widths[ci], rowH).fillAndStroke(panel, line);
      else doc.rect(x, ry, widths[ci], rowH).stroke(line);
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(isLabel ? teal : ink)
        .text(cell, x + 7, ry + (rowH - 9) / 2, { width: widths[ci] - 14, height: rowH - 4, ellipsis: true, lineBreak: false });
      x += widths[ci];
    });
  });
  return y + rows.length * rowH;
}
