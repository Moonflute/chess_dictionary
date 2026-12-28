// Optional training input only. Rasterize open-source glyphs on a transparent
// background. No book, scan, or user file participates in training.
import { Resvg } from '@resvg/resvg-js'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { defaultPieces } from 'react-chessboard'

const letters = 'KQRBNPkqrbnp'
for (const face of ['board', 'DejaVu Sans', 'DejaVu Sans Mono', 'Noto Sans Symbols 2']) {
  for (const [i, letter] of [...letters].entries()) {
    const piece = defaultPieces[(i < 6 ? 'w' : 'b') + letter.toUpperCase()]
    const svg = face === 'board'
      ? renderToStaticMarkup(createElement(piece)).replaceAll('100%', '80')
      : `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80">
        <g font-family="${face}" font-size="63" text-anchor="middle">
          <text x="40" y="62" fill="white">${String.fromCodePoint(0x265a + i % 6)}</text>
          <text x="40" y="62" fill="black">${String.fromCodePoint(0x2654 + i)}</text>
        </g></svg>`
    process.stdout.write(new Resvg(svg).render().pixels)
  }
}
