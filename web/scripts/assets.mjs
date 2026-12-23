// Copy only assets shipped by the exact dependency versions in package-lock.json.
import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const path = (rel) => fileURLToPath(new URL(rel, root))
for (const ext of ['mjs', 'wasm']) {
  const file = 'ort-wasm-simd-threaded.' + ext
  copyFileSync(path('node_modules/onnxruntime-web/dist/' + file), path('public/' + file))
}
cpSync(path('node_modules/pdfjs-dist/cmaps'), path('public/cmaps'), { recursive: true })
mkdirSync(path('public/ocr'), { recursive: true })
for (const asset of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  ...['chi_sim', 'eng'].map(
    (lang) => `@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`
  ),
]) {
  copyFileSync(path('node_modules/' + asset), path('public/ocr/' + asset.split('/').pop()))
}
if (!existsSync(path('public/bge.onnx')) || !existsSync(path('public/vocab.json'))) {
  console.info('基础模式可用。要启用语义增强，请先执行 npm run models，再重新启动或构建。')
}
