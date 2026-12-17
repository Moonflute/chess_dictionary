import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const knight = readFileSync('public/favicon.svg', 'utf8')
const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
mkdirSync('public/icons', { recursive: true })

function render(path, size, scale) {
  // The maskable knight, including both corners of the base, fits in a centered 80% circle.
  const pad = (1 - scale) * size / 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <rect width="100%" height="100%" fill="${manifest.background_color}"/>
    <g transform="translate(${pad} ${pad}) scale(${scale})">${knight}</g>
  </svg>`
  const png = new Resvg(svg).render().asPng()
  writeFileSync('public/' + path, png)
}

for (const { src, sizes, purpose } of manifest.icons) {
  render(src, parseInt(sizes, 10), purpose === 'maskable' ? 0.62 : 0.78)
}
render('icons/apple-touch-icon.png', 180, 0.78)
