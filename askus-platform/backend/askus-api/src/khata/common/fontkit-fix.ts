import { dirname } from 'path';

interface Processor { applyAnchor(mark: { markAnchor: unknown }, base: unknown, index: number): void; fixed?: boolean }

/**
 * The library that places letters in a PDF crashes when a font says "no fixed place" for a mark, which the fonts of Telugu, Malayalam and
 * Punjabi do for everyday letters. By the font rules such a mark stays where it is, so that is what this makes it do.
 */
export function fixMarks(font: Buffer) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fontkit = require(require.resolve('fontkit', { paths: [dirname(require.resolve('pdfkit'))] })) as { create(b: Buffer): { _layoutEngine?: { engine?: { GPOSProcessor?: Processor } } } };
  const p = fontkit.create(font)._layoutEngine?.engine?.GPOSProcessor, proto = p && (Object.getPrototypeOf(p) as Processor);
  if (!proto || proto.fixed) return;
  const place = proto.applyAnchor;
  proto.applyAnchor = function (this: Processor, mark, base, index) { if (base && mark?.markAnchor) place.call(this, mark, base, index); };
  proto.fixed = true;
}
