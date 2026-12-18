import { Chess, SQUARES } from 'chess.js'
import { attacks } from './score.js'

// A puzzle uses isolated sentries, not a playable chess position. The lantern isn't a blocker.
export const levels = [
  { title: '달빛 회랑', start: 'a1', goal: 'f8', guards: 'bh7 na5' },
  { title: '성벽의 그림자', start: 'h1', goal: 'a8', guards: 'rh6 ph5 ph7 nc3 bf6' },
  { title: '기사의 순찰', start: 'h1', goal: 'a8', guards: 'ba3 bd3 pc5 pe4', patrol: ['ng4', 'nh2'] },
]

export function mazeBoard(level, steps) {
  const puzzle = levels[level]
  const game = new Chess()
  game.clear()
  const guards = puzzle.guards.split(' ')
  if (puzzle.patrol) guards.push(puzzle.patrol[steps % 2])
  for (const guard of guards) game.put({ type: guard[0], color: 'b' }, guard.slice(1))
  const beams = attacks(game, 'b')
  const pieces = game.board().flat().filter(Boolean)
  return { beams, pieces, blocked: [...beams.squares, ...pieces.map(p => p.square)] }
}

export function mazeStart(level = 0) {
  return { level, square: levels[level].start, steps: 0, message: '' }
}

export function mazeStep(state, direction) {
  const { level, square, steps, won } = state
  const i = SQUARES.indexOf(square)
  const j = i + direction
  if (won || !SQUARES[j] || Math.abs(i % 8 - j % 8) > 1 || ![1, 8].includes(Math.abs(direction))) return state
  const next = SQUARES[j]
  const danger = [steps, steps + 1].some(t => mazeBoard(level, t).blocked.includes(next))
  if (danger) return { ...mazeStart(level), message: next + '에서 발각! 출발점으로 돌아왔어요.' }
  return { level, square: next, steps: steps + 1, won: next === levels[level].goal, message: '' }
}
