import { cpSync, mkdirSync } from 'node:fs'

// PDF.js needs these at run time, including Korean CMaps for non-embedded fonts.
const target = 'work/static/pdfjs'
mkdirSync(target, { recursive: true })
for (const name of ['manifest.webmanifest', 'favicon.svg', 'icons']) {
  cpSync('public/' + name, 'work/static/' + name, { recursive: true })
}
for (const name of ['cmaps', 'standard_fonts', 'iccs', 'wasm', 'LICENSE']) {
  cpSync('node_modules/pdfjs-dist/' + name, target + '/' + name, { recursive: true })
}

// Single-threaded WebAssembly works on Pages without cross-origin isolation.
const engine = 'work/static/assets/stockfish/'
mkdirSync(engine, { recursive: true })
for (const name of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  cpSync('node_modules/stockfish/bin/' + name, engine + name)
}
cpSync('node_modules/stockfish/Copying.txt', engine + 'Copying.txt')

// Image-only pages use the local English LSTM model for Latin chess notation.
// All paths live within the Pages scope, including the worker and its core.
const ocr = 'work/static/assets/ocr/'
mkdirSync(ocr, { recursive:true })
for (const name of ['worker.min.js', 'worker.min.js.LICENSE.txt']) {
  cpSync('node_modules/tesseract.js/dist/'+name, ocr+name)
}
for (const name of ['tesseract-core-lstm.wasm.js','LICENSE']) {
  cpSync('node_modules/tesseract.js-core/'+name, ocr+name)
}
cpSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',ocr+'eng.traineddata.gz')
