import { Chess } from 'chess.js'

// chess.js includes the en passant square only when a legal capture exists.
export const positionKey = fen => fen.split(' ').slice(0, 4).join(' ')
export const moveKey = move => move.from + move.to + (move.promotion ?? '')

export function replay(moves, cursor = moves.length) {
  const game = new Chess()
  for (let i = 0; i < cursor; i++) game.move(moves[i], { strict: true })
  return game
}

export function notation(moves) {
  return moves.map((san, i) => i % 2 ? san : (i / 2 + 1) + '. ' + san).join(' ')
}

export function moveLabel(san, ply) {
  return (Math.floor(ply / 2) + 1) + (ply % 2 ? '... ' : '. ') + san
}

export const start = { moves: [], cursor: 0 }
export function seek(line, cursor) {
  return { ...line, cursor: Math.max(0, Math.min(cursor, line.moves.length)) }
}

export function play(line, san) {
  const { moves, cursor } = line
  if (moves[cursor] === san) return seek(line, cursor + 1)
  return { moves: [...moves.slice(0, cursor), san], cursor: cursor + 1 }
}
