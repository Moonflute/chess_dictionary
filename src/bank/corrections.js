import { SQUARES } from 'chess.js'
import { encodeShape } from '../learning/printStyle.js'
import { setupPieces } from '../reader/study.js'

// Conversion reads the print from a8 to h1. The solving board can face
// Black, but that only changes the display, not the order of printed tiles.
export function changedTiles(sourceFen, fen) {
  if (sourceFen.split(' ')[0] === fen.split(' ')[0]) return []
  const before = setupPieces(sourceFen), after = setupPieces(fen)
  return SQUARES.flatMap((square,tile) => {
    const from = before[square] || '.', symbol = after[square] || '.'
    return from === symbol ? [] : [{ tile,from,symbol }]
  })
}

export function prepareEdit(row, value) {
  const sourceFen = row.sourceFen || row.fen
  const changes = changedTiles(sourceFen,value.fen)
  const edit = { ...value }
  if (!value.moves.length) edit.positionOnly = true
  if (changes.length || row.sourceFen) edit.sourceFen = sourceFen
  if (changes.length) {
    // Retain the actual print when relabeling a previously corrected tile.
    // Reverting a square to the original recognition removes its example.
    const existing = new Map(row.samples?.map(s => [s.tile,s.shape]))
    edit.samples = changes.filter(c => existing.has(c.tile)).map(c => ({ ...c,shape:existing.get(c.tile) }))
  }
  return edit
}

export function missingSamples(row, edit) {
  if (!edit) return []
  return changedTiles(edit.sourceFen || row.fen,edit.fen)
    .filter(c => !edit.samples?.some(s => s.tile===c.tile && s.symbol===c.symbol && s.from===c.from))
}

export function learnTiles(row, edit, tiles) {
  const sourceFen = edit.sourceFen || row.fen
  const samples = changedTiles(sourceFen,edit.fen).map(c => ({ ...c,shape:encodeShape(tiles,c.tile) }))
  return { ...edit, sourceFen, samples }
}
