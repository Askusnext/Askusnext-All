// Puts the RC reader's static files into public/: pdf.js's worker and the OCR worker shared with insurance-web.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
mkdirSync('public/ocr', { recursive: true })
copyFileSync(join(dirname(require.resolve('pdfjs-dist/package.json')), 'build', 'pdf.worker.min.mjs'), 'public/pdf.worker.min.mjs')

await build({
  entryPoints: ['../insurance-web/src/lib/ocrWorker.ts'],
  outfile: 'public/ocr/worker.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  alias: { 'onnxruntime-web': 'onnxruntime-web/wasm' },
  logLevel: 'warning',
})

copyFileSync(join(dirname(require.resolve('onnxruntime-web/wasm')), 'ort-wasm-simd-threaded.wasm'), 'public/ocr/ort-wasm-simd-threaded.wasm')
