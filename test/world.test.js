import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Chess, SQUARES } from 'chess.js'
import { matchPgn } from '../src/library.js'
import { play, positionKey, replay, seek } from '../src/position.js'
import { animation, attacks, coords, credits, describe, loadScore, portals, timeline } from '../src/world/score.js'
import { levels, mazeBoard, mazeStart, mazeStep } from '../src/world/maze.js'
import { pitch } from '../src/world/sound.js'

const data = JSON.parse(readFileSync('public/data/openings.json', 'utf8'))

test('one set of real portals per position, with independent study and exploration cursors', () => {
  const source = { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], cursor: 4 }
  const game = replay(source.moves, source.cursor)
  const doors = portals(data, game)
  assert.deepEqual(doors.slice(0, 3).map(d => [d.san, d.title, d.theme]), [
    ['Bc4', '이탈리안 게임', 'florence'], ['Bb5', '루이 로페즈', 'palace'], ['d4', '스카치 게임', 'moor'],
  ])
  assert.deepEqual(portals(data, replay(['Nf3', 'Nc6', 'e4', 'e5'])).map(d => d.key), doors.map(d => d.key))
  assert.equal(new Set(doors.map(d => d.uci)).size, doors.length)
  const branch = play(source, 'Bb5')
  assert.equal(positionKey(replay(branch.moves).fen()), doors[1].key)
  const alternate = play(seek(branch, 4), 'd4')
  assert.equal(positionKey(replay(alternate.moves).fen()), doors[2].key)
  assert.equal(source.cursor, 4)
  assert.equal(source.moves.join(' '), 'e4 e5 Nf3 Nc6 Bc4 Nf6')
  assert.equal(new Set(portals(data, new Chess()).slice(0, 3).map(d => d.theme)).size, 3)
})

test('laser endpoints use actual attacks and stop on the first blocker', () => {
  const game = replay(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])
  const bishop = attacks(game, 'w', 'c4')
  assert.ok(bishop.rays.some(ray => ray.from === 'c4' && ray.to === 'f7'))
  assert.ok(!bishop.squares.includes('g8'))
  assert.deepEqual(attacks(game, 'w', 'a2').squares, ['b3'])
  assert.deepEqual(attacks(game, 'w', 'f3').rays, [])
  for (const color of ['w', 'b']) {
    assert.deepEqual(attacks(game, color).squares, SQUARES.filter(s => game.isAttacked(s, color)))
  }
})

test('every maze can be crossed on foot without entering either patrol phase', () => {
  for (const [index, level] of levels.entries()) {
    const initial = mazeStart(index)
    for (const phase of [0, 1]) {
      assert.ok(!mazeBoard(index, phase).blocked.includes(initial.square))
    }
    const queue = [initial]
    const seen = new Set([initial.square])
    while (queue.length) {
      const state = queue.shift()
      for (const delta of [1, -1, 8, -8]) {
        const next = mazeStep(state, delta)
        if (seen.has(next.square)) continue
        seen.add(next.square)
        queue.push(next)
      }
    }
    assert.ok(seen.has(level.goal), level.title)
  }
  assert.equal(mazeStep(mazeStart(), -1).steps, 0)
  const failed = mazeStep(mazeStep(mazeStart(), -8), 1)
  assert.equal(failed.square, 'b2')
  assert.match(mazeStep(failed, 8).message, /발각/)
  assert.notDeepEqual(mazeBoard(2, 0).beams, mazeBoard(2, 1).beams)
})

test('camera, pitch and capture effects follow the same square including special moves', () => {
  assert.deepEqual(coords('a8'), [-3.5, -3.5])
  assert.deepEqual(coords('h1'), [3.5, 3.5])
  assert.ok(SQUARES.every(s => pitch(s) > 0 && Number.isFinite(pitch(s))))
  assert.ok(pitch('e4') > pitch('d4'))
  const ep = timeline(['e4', 'a6', 'e5', 'd5', 'exd6']).at(-1)
  assert.equal(animation(ep).captured, 'd5')
  for (const [san, side] of [['O-O', ['h1', 'f1']], ['O-O-O', ['a1', 'd1']]]) {
    const move = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').move(san)
    assert.deepEqual(animation(move).rook, side)
  }
  const promotion = new Chess('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1').move('axb8=N')
  assert.equal(animation(promotion).captured, 'b8')
  assert.equal(promotion.promotion, 'n')
})

test('PGN playback validates main lines, rejects unsupported starts, and reaches the final credits', () => {
  const sample = loadScore('1. e4 e5 2. Bc4 {bishop} Nc6 (2... Nf6) 3. Qh5 Nf6 4. Qxf7# 1-0')
  const log = timeline(sample.moves)
  const frame = describe(data, new Chess(log.at(-1).after), log.at(-1), log.length)
  assert.equal(frame.mate, true)
  assert.equal(frame.pieces.length, 31)
  assert.equal(sample.result, '1-0')
  assert.equal(credits(log).checks, 1)
  assert.equal(credits(log).captures, 1)
  assert.throws(() => loadScore('1. e4 e5 2. e7'))
  assert.throws(() => loadScore('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K3 w - - 0 1"]\n\n1. Kf2'))
  for (const guide of data.guides) {
    const line = guide.lines.find(item => item.section === 'game')
    assert.deepEqual(loadScore(matchPgn(line)).moves, line.moves)
  }
})
