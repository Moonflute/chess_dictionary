import { SQUARES } from 'chess.js'

// All pointer, keyboard and arrow coordinates use visual order, starting at the top left.
export function boardSquares(orientation) {
  return orientation === 'black' ? [...SQUARES].reverse() : SQUARES
}

export function squareAt(squares, rect, x, y) {
  const col = Math.floor((x - rect.left) * 8 / rect.width)
  const row = Math.floor((y - rect.top) * 8 / rect.height)
  if (col >= 0 && col < 8 && row >= 0 && row < 8) return squares[row * 8 + col]
  return null
}

// A knight arrow runs two squares along the long axis, then turns one square.
// The SVG path starts by going right and turning down. Mirror or transpose it
// in screen coordinates so the same path works for all eight jumps.
export function knightTransform(dx, dy) {
  if (Math.abs(dx * dy) !== 2) return null
  const x = Math.sign(dx), y = Math.sign(dy)
  return Math.abs(dx) === 2 ? `scale(${x} ${y})` : `matrix(0 ${y} ${x} 0 0 0)`
}

// A target can have four legal moves when a pawn reaches the last rank.
export function legalTargets(game, from) {
  const targets = new Map()
  if (!from) return targets
  for (const move of game.moves({ square: from, verbose: true })) {
    if (!targets.has(move.to)) targets.set(move.to, [])
    targets.get(move.to).push(move)
  }
  return targets
}
