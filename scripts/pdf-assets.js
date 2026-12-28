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
