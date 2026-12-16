import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { candidates, lookup, rapidStats, matchPgn } from '../src/library.js'
import { positionKey, replay } from '../src/position.js'

const db = JSON.parse(readFileSync('public/data/openings.json', 'utf8'))
const first = ["e4","d4","e4 e5","d4 d5","d4 Nf6","e4 d5","e4 e6","e4 c6","e4 c5 Bc4","e4 c5 Nf3 Nc6","e4 c5 Nf3 d6","e4 c5 Nf3 e6"]
let choices = 0
for (const path of first) {
  const game = replay(path.split(' '))
  const sample = rapidStats(db, game)
  for (const c of candidates(db, game, sample)) {
    if (c.stats.games * 20 < sample.total) continue
    choices++
    assert.ok(c.note, path + ' ' + c.san)
    game.move(c.san, { strict: true })
    assert.ok(lookup(db, game.history({ verbose: true })).note, path + ' ' + c.san)
    game.undo()
  }
}
assert.equal(choices, 50)
console.log('Opening sample:', first.length, 'positions,', choices, 'frequent moves annotated')
const gaps = []
const seen = new Set()
let covered = 0
for (const guide of db.guides) {
  const routes = guide.lines.filter(l => l.section === 'routes')
  for (const line of guide.lines.filter(l => l.match)) {
    const match = new Chess()
    match.loadPgn(matchPgn(line), { strict: true })
    assert.deepEqual(match.history(), line.moves)
    assert.equal(match.getHeaders().Result, line.match.result)
    assert.equal(match.getHeaders().White, line.match.white)
    assert.ok(line.byStep[line.moves.length], line.id + ' needs final position commentary')
  }
  for (const line of routes) {
    const game = new Chess()
    for (const san of line.moves) {
      const sample = rapidStats(db, game)
      const key = positionKey(game.fen())
      if (sample && !seen.has(key)) {
        seen.add(key)
        for (const c of candidates(db, game, sample)) {
          if (c.stats.games * 20 < sample.total) continue
          const before = game.history().join(' ')
          game.move(c.san, { strict: true })
          const after = lookup(db, game.history({ verbose: true })).note
          game.undo()
          if (!c.note || !after) {
            gaps.push([c.stats.games, before, c.san])
          } else covered++
        }
      }
      game.move(san, { strict: true })
    }
  }
}
console.log('Along study routes (5% or more):', seen.size, 'sampled positions,', covered, 'annotated,', gaps.length, 'missing')
for (const [count, path, move] of gaps.sort((a, b) => b[0] - a[0]).slice(0, 15)) console.log(count, path, '→', move)
assert.equal(gaps.length, 0, 'Missing explanations at common moves on study routes')
