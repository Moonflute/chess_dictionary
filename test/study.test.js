import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { approvedVideos } from '../scripts/build-study.js'
import { candidates, guideMatch, lookup, rapidStats, searchGuide } from '../src/library.js'
import { positionKey, replay } from '../src/position.js'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const db = read('public/data/openings.json')
const guide = db.guide
const play = s => replay(s.split(' '))
const history = game => game.history({ verbose: true })
const sum = a => a.reduce((t, n) => t + n, 0)
const subset = db.openings.filter(o => /^e4 e5 Nf3 Nc6 (Bc4|Bb5|d4)( |$)/.test(o.moves.join(' ')))

test('every candidate at the 28 early forks in 478 opening lines has an explanation before and after moving', () => {
  const branches = new Map()
  assert.equal(subset.length, 478)
  for (const item of subset) {
    const game = new Chess()
    for (const san of item.moves.slice(0, 8)) {
      if (game.history().length >= 4) {
        const key = positionKey(game.fen())
        if (!branches.has(key)) branches.set(key, { moves: game.history(), choices: new Set() })
        branches.get(key).choices.add(san)
      }
      game.move(san, { strict: true })
    }
  }
  const forks = [...branches.values()].filter(b => b.choices.size > 1)
  assert.equal(forks.length, 28)
  assert.equal(sum(forks.map(f => f.choices.size)), 114)
  for (const { moves, choices } of forks) {
    const options = candidates(db, replay(moves))
    for (const san of choices) {
      assert.ok(options.find(c => c.san === san)?.note, moves.join(' ') + ' ' + san)
      assert.ok(lookup(db, history(replay([...moves, san]))).note)
    }
  }
})

test('frequent rapid moves in the study scope have notes even outside the book', () => {
  const seen = new Set()
  let common = 0, outside = 0
  for (const line of [...subset, ...guide.lines]) {
    const game = new Chess()
    const through = line.section ? db.rapid.plies : 8
    for (const [ply, san] of line.moves.slice(0, through).entries()) {
      const key = positionKey(game.fen())
      if (ply >= 4 && db.rapid.positions[key] && !seen.has(key)) {
        seen.add(key)
        const sample = rapidStats(db, game)
        const book = new Set(candidates(db, game).map(c => c.uci))
        for (const c of candidates(db, game, sample)) {
          if (c.stats.games * 20 < sample.total) continue
          common++
          if (!book.has(c.uci)) outside++
          assert.ok(c.note, game.history().join(' ') + ' ' + c.san)
          game.move(c.san, { strict: true })
          assert.ok(lookup(db, history(game)).note)
          game.undo()
        }
      }
      game.move(san, { strict: true })
    }
  }
  assert.deepEqual([seen.size, common, outside], [29, 113, 40])
})

test('study ranking, actual frequencies and the rating of the side to move stay separate', () => {
  const game = play('e4 c5')
  assert.deepEqual(candidates(db, game).slice(0, 4).map(m => m.san), ['Nf3', 'Nc3', 'c3', 'd4'])
  const sample = rapidStats(db, game)
  const actual = candidates(db, game, sample)
  assert.equal(sample.total, 8975)
  assert.equal(rapidStats(db, game, '1').total, 2848)
  assert.equal(actual[0].stats.games, 4519)
  assert.equal(actual[1].san, 'Bc4')
  assert.equal(sum(actual.map(c => c.stats.games)), sample.total)
  assert.ok(actual.length > candidates(db, game).length)
  const root = rapidStats(db, new Chess())
  assert.equal(root.total, db.rapid.totals.accepted)
  assert.equal(sum([0, 1, 2, 3].map(b => rapidStats(db, new Chess(), b).total)), root.total)
  const base = play('e4 e5 Nf3 Nc6 Bc4')
  assert.equal(candidates(db, base)[0].san, 'Bc5')
  assert.equal(candidates(db, base, rapidStats(db, base))[0].san, 'Nf6')
  assert.equal(rapidStats(db, base).total, 6945)
})

test('321 sampled positions retain all observed legal moves, with 50 and 200 game thresholds', () => {
  assert.equal(Object.keys(db.rapid.positions).length, 321)
  for (const fen of Object.keys(db.rapid.positions)) {
    const game = new Chess(fen + ' 0 1')
    const rows = rapidStats(db, game)
    assert.ok(rows.total >= 200)
    for (const { stats } of candidates(db, game, rows)) {
      if (stats.games < 50) assert.equal(stats.wdl, null)
      else assert.equal(sum(stats.wdl), stats.games)
    }
  }
  const key = positionKey(new Chess().fen())
  const mock = { rapid: { positions: { [key]: { e2e4: [199, 0, 0, 1, 0, 0] } } } }
  assert.equal(rapidStats(mock, new Chess(), 0), null)
  assert.equal(rapidStats(mock, new Chess()).total, 200)
})

test('eight annotated paths stay legal and join exploration only at the correct ply', () => {
  assert.equal(guide.lines.length, 8)
  for (const line of guide.lines) {
    const game = new Chess()
    for (const [i, san] of line.moves.entries()) {
      if (line.section === 'routes') {
        assert.ok(candidates(db, game).some(c => c.san === san), line.id + ' missing ' + san)
      }
      game.move(san, { strict: true })
      assert.ok(line.byStep[i + 1] || lookup(db, history(game)).note, line.id + ' ' + san)
    }
  }
  assert.equal(guideMatch(guide, history(play('e4 e5 Nf3 Nc6'))), null)
  assert.equal(guideMatch(guide, history(play('e4 e5 Nf3 Nc6 Bc4 Nf6'))).item.id, 'I2')
  assert.equal(searchGuide(guide, '에반스 갬빗').id, 'I4')
  assert.equal(searchGuide(guide, 'Evans Gambit').id, 'I4')
  assert.equal(searchGuide(guide, '헝가리 디펜스').id, 'K3')
  assert.equal(searchGuide(guide, 'Ng5').id, 'K1')
  const game = searchGuide(guide, '칼센')
  assert.equal(game.start, 22)
  assert.deepEqual(game.moves.slice(-3), ['c6', 'd4', 'd5'])
  const evans = guide.lines.find(l => l.id === 'I4')
  assert.equal(replay(evans.moves, 12).moves().includes('cxd4'), false)
  assert.ok(!candidates(db, play('e4 e5 Nf3 Nc6 Bc4 Bc5')).some(c => c.san === 'Ng5'))
})

test('Ng5 examples and independent engine lines agree on legal replies', () => {
  const tactics = read('data/sources/italian-tactics.json')
  for (const [i, branch] of tactics.analyses.entries()) {
    const game = play(branch.path)
    assert.equal(positionKey(game.fen()), branch.fen)
    assert.equal(branch.lines.length, tactics.multiPV)
    for (const pv of branch.lines) {
      assert.equal(pv.depth, tactics.depth)
      play(branch.path + ' ' + pv.moves)
    }
    const first = branch.lines[0].moves.split(' ')[0]
    assert.equal(first, ['Qxg5', 'Bxg5', 'd5', 'Nxf7'][i])
    if (i < 3) {
      const exercise = guide.lines.find(l => l.section === 'knight' && l.moves.slice(0, 7).join(' ') === branch.path)
      assert.equal(exercise.moves[7], first)
    }
  }
})

test('draft and unapproved videos never enter the index', () => {
  assert.deepEqual(guide.videos, [])
  const row = { channel: 'unapproved', status: 'draft', line: 'I1' }
  assert.deepEqual(approvedVideos({ channels: [], videos: [row] }, guide.lines), [])
  assert.throws(() => approvedVideos({ channels: [], videos: [{ ...row, status: 'reviewed' }] }, guide.lines))
})
