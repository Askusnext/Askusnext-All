// Files that a library loads by address and Next.js cannot bundle. We serve them ourselves, so nothing comes from another company's server.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const places = createRequire(import.meta.url).resolve.paths('x');
mkdirSync('public/scan', { recursive: true });
for (const [from, to] of [['zxing-wasm/dist/reader/zxing_reader.wasm', 'zxing_reader.wasm'], ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs']]) {
  const file = places.map((p) => join(p, from)).find(existsSync);
  if (!file) throw new Error(`${from} is not installed. Run npm install first.`);
  copyFileSync(file, `public/scan/${to}`);
}
