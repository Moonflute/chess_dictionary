import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultPieces } from 'react-chessboard'
import { Resvg } from '@resvg/resvg-js'
import { SQUARES } from 'chess.js'
import { classifier, grayscale, piecesFrom, scanCandidates } from '../src/learning/recognition.js'
import { checkSetup, placePiece, setupFen, setupPieces, moveBoard, replayBoard, startingBoard } from '../src/reader/study.js'

test('blank drafts, drag, king relocation, erasure and black to play', () => {
  const empty = setupFen({}, 'w', '')
  assert.deepEqual(setupPieces(empty), {})
  assert.throws(() => checkSetup(empty))
  let pieces = placePiece({},'b1','K')
  pieces = placePiece(pieces,'g5','K')
  pieces = placePiece(pieces,'c2','k')
  pieces = placePiece(pieces,'a7','p')
  pieces = placePiece(pieces,'a2','p','a7')
  assert.deepEqual(pieces,{ g5:'K', c2:'k', a2:'p' })
  assert.deepEqual(placePiece(pieces,'a2',''),{ g5:'K', c2:'k' })
  const fen = checkSetup(setupFen(pieces,'b',''))
  const game = replayBoard(moveBoard(startingBoard,{ type:'edit', fen }))
  assert.equal(game.turn(),'b')
  assert.equal(game.move('a1=Q').promotion,'q')
})

test('editing an incomplete scan preserves duplicates until corrected, impossible material cannot be applied', () => {
  const double = setupPieces('4k3/8/8/8/8/8/8/3KK3 w - - 0 1')
  assert.deepEqual(double,{ e8:'k', d1:'K', e1:'K' })
  assert.deepEqual(placePiece(double,'a1','K'),{ e8:'k',a1:'K' })
  assert.throws(() => checkSetup('4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1'), /승격/)
  assert.equal(checkSetup('4k3/8/8/8/8/8/PPPPPPP1/QQ2K3 w - - 0 1').split(' ')[1],'w')
})

const model = classifier(Uint8Array.from(readFileSync('src/learning/pieces.bin')).buffer)
function printed(pieces, spacing, slope) {
  const gray = new Uint8Array(320*320).fill(250)
  SQUARES.forEach((square,i) => {
    const x = i%8, y = i>>3
    const symbol = pieces[square]
    let pixels
    if (symbol) {
      const piece = defaultPieces[(symbol === symbol.toUpperCase() ? 'w' : 'b') + symbol.toUpperCase()]
      const svg = renderToStaticMarkup(createElement(piece)).replaceAll('100%', '36')
      pixels = new Resvg(svg,{ font:{ loadSystemFonts:false } }).render().pixels
    }
    for (let dy=0;dy<40;dy++) for (let dx=0;dx<40;dx++) {
      const offset = (40*y+dy)*320 + x*40+dx
      if ((x+y)%2 && (dx+slope*dy+80*spacing)%spacing<2) gray[offset]=15
      if (!pixels || dx<2 || dy<2 || dx>=38 || dy>=38) continue
      const p = 4*((dy-2)*36+dx-2)
      gray[offset] = Math.min(255, Math.round(pixels[p] + gray[offset]*(1-pixels[p+3]/255)))
    }
  })
  return gray
}

test('striped dark squares stay empty and real pieces on them survive both hatch directions', () => {
  const pieces = { b8:'k', d4:'P', f7:'r', a1:'K' }
  for (const [spacing,slope] of [[6,1],[9,-1]]) {
    const results = scanCandidates(printed(pieces,spacing,slope),model)
    assert.deepEqual(piecesFrom(results[0].cells,false).pieces,pieces)
    assert.deepEqual(piecesFrom(results[0].cells,true).pieces,{ g1:'k', e5:'P', c2:'r', h8:'K' })
  }
})

test('candidate boards are unique, capped at three and mark conflicting cells for correction', () => {
  const gray = grayscale({ data:new Uint8Array(320*320*4).fill(255) })
  let n = 0
  const choices = scanCandidates(gray,() => {
    const i = n++ % 64
    const variant = Math.floor((n-1)/64)
    const symbol = i===0 ? 'k' : i===63 ? 'K' : i===10 ? 'pbnr'[variant] : '.'
    return { symbol,score: .98 }
  })
  assert.equal(choices.length,3)
  assert.equal(new Set(choices.map(r => r.cells[10].symbol)).size,3)
  assert.equal(choices[0].cells[10].symbol,'p')
  assert.ok(choices.every(r => piecesFrom(r.cells,false).unsure.includes('c7')))
  assert.deepEqual(scanCandidates(gray,() => ({ symbol:'Q', score:.99 })),[])
  assert.equal(scanCandidates(gray,model).length,1)
})
