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
