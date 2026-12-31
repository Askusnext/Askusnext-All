// Puts the bill reader (PaddleOCR on ONNX Runtime) together in public/ocr. It uses the same packages as the reader of the other Askus websites.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
await build({
  entryPoints: ['workers/ocr.ts'], outfile: 'public/ocr/worker.js', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
  // The processor-only build of ONNX Runtime: 15 MB instead of 30.
  alias: { 'onnxruntime-web': 'onnxruntime-web/wasm' }, logLevel: 'warning',
});
// ONNX Runtime looks for its wasm next to the worker.
copyFileSync(join(dirname(require.resolve('onnxruntime-web/wasm')), 'ort-wasm-simd-threaded.wasm'), 'public/ocr/ort-wasm-simd-threaded.wasm');

// The PP-OCRv6 tiny model (PaddlePaddle, Apache 2.0) is kept in the repository. A file that is not exactly the one we tested is refused.
for (const [name, sum] of [['detection.ort', '2816e82d26a09d6af722492f80f3059d458377c084eca88f34d84ddf9b385580'], ['recognition.ort', 'efc46adf1bde1e05b58748268abb0e71791bfa8616c435676bbca13d1ea47767'], ['letters.txt', '2f3717bbd530b681b6db3be35cc485e8a41a932b9558b833986bf0894eb21f2d']]) {
  const got = createHash('sha256').update(readFileSync(`public/ocr/${name}`)).digest('hex');
  if (got !== sum) throw new Error(`${name} has the checksum ${got}, not ${sum}`);
}
