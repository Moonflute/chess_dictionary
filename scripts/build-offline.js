import { relative, join, sep } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

// Vite has assigned the JS and CSS filenames by the time postbuild runs.
const worker = readFileSync('src/service-worker.js', 'utf8')
const index = readFileSync('dist/index.html', 'utf8')
const manifest = JSON.parse(readFileSync('dist/manifest.webmanifest', 'utf8'))
for (const path of ['manifest.webmanifest', 'icons/apple-touch-icon.png']) {
  assert.ok(index.includes('href="' + manifest.id + path + '"'), 'Check the Pages base for ' + path)
}
// Older offline releases serve their cached home page even for query parameters.
// Separate entry points bypass a stale first-run or 3D screen on first visit.
writeFileSync('dist/3d.html', index)
writeFileSync('dist/library.html', index)
writeFileSync('dist/update.html', index)
const files = [
  'index.html', '3d.html', 'library.html', 'update.html', 'manifest.webmanifest', 'favicon.svg',
  ...['assets', 'icons', 'pdfjs'].flatMap(dir =>
    readdirSync(join('dist', dir), { recursive: true, withFileTypes: true })
      .filter(file => file.isFile())
      .map(file => relative('dist', join(file.parentPath, file.name)).split(sep).join('/'))
      .sort()),
]
// Fail closed if a future change reintroduces public study data.
for (const name of readdirSync('dist', { recursive: true, withFileTypes: true })) {
  if (!name.isFile()) continue
  const path = relative('dist', join(name.parentPath, name.name)).split(sep).join('/')
  assert.ok((files.includes(path) || path === 'licenses.txt' || path === 'sw.js') && !/\.(pdf|chess|csv|tsv|json|map|pgn)$/i.test(path),
    'Unexpected public asset: ' + path)
}
const hash = createHash('sha256').update(worker)
for (const file of files) hash.update(file).update(readFileSync('dist/' + file))
const revision = hash.digest('hex').slice(0, 20)
const urls = files.map(file => file === 'index.html' ? './' : file)
writeFileSync('dist/sw.js', 'self.precache = ' + JSON.stringify({ revision, urls }) + '\n' + worker)
console.log('Offline cache:', revision, urls.length, 'files')
