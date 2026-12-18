import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { approvedVideos } from '../scripts/build-study.js'
import { candidates, guideMatch, guideOpenings, lookup, matchPgn, rapidStats, search, searchGuide,
  searchIndex, sicilianBranch, studyGame, videoLine, videosFor } from '../src/library.js'
import { positionKey, replay } from '../src/position.js'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
const db = read('public/data/openings.json')
const [guide, ruy, scotch] = db.guides
const lines = db.guides.flatMap(g => g.lines)
const play = s => replay(s.split(' '))
const history = game => game.history({ verbose: true })
const sum = a => a.reduce((t, n) => t + n, 0)
const subset = db.openings.filter(o => /^e4 e5 Nf3 Nc6 (Bc4|Bb5|d4)( |$)/.test(o.moves.join(' ')))

test('each family has playable source lines and its routes lead back to the right lesson', () => {
  for (const g of db.guides) {
    assert.ok(guideOpenings(db.openings, g).length, g.id)
    for (const route of g.lines.filter(l => l.section === 'routes')) {
      const result = guideMatch(db.guides, history(replay(route.moves)))
      assert.equal(result.item.id, route.id)
      assert.equal(result.cursor, route.moves.length)
    }
  }
  const sicilian = db.guides.find(g => g.id === 'sicilian')
  const rows = guideOpenings(db.openings, sicilian)
  assert.equal(rows.length, 400)
  const e6 = rows.filter(row => sicilianBranch(row) === '2.Nf3 e6')
  assert.equal(e6.length, 63)
  const matches = search(searchIndex({ lessons: [], openings: e6 }), '타이마노프')
  assert.ok(matches.length && matches.every(o => o.name.includes('Taimanov')))
})

test('Sicilian choices have notes through White’s third move and every Accelerated Dragon line', () => {
  const family = db.guides.find(g => g.id === 'sicilian')
  const start = family.lines.find(l => l.id === 'SI9').moves.slice(0, 8)
  let accelerated = 0
  const seen = new Set()
  for (const row of guideOpenings(db.openings, family)) {
    const full = start.every((m, i) => row.moves[i] === m)
    if (full) accelerated++
    const game = new Chess()
    for (const san of full ? row.moves : row.moves.slice(0, 5)) {
      const path = [...game.history(), san].join(' ')
      if (!seen.has(path)) {
        assert.ok(candidates(db, game).find(c => c.san === san)?.note, path)
        game.move(san, { strict: true })
        assert.ok(lookup(db, history(game)).note, path)
        seen.add(path)
      } else game.move(san, { strict: true })
    }
  }
  assert.equal(accelerated, 14)
})

test('taking the queen in the Caro-Kann Two Knights game allows immediate mate', () => {
  const game = replay(lines.find(l => l.id === 'GMCK6').moves, 15)
  game.move('Nxe4', { strict: true })
  game.move('Bxf7#', { strict: true })
  assert.ok(game.isCheckmate())
})

test('two Dragon move orders meet after White’s ninth move, preserving their different undo paths', () => {
  const g = db.guides.find(g => g.id === 'sicilian')
  const regular = g.lines.find(l => l.id === 'SI2')
  const fast = g.lines.find(l => l.id === 'SI9')
  assert.ok(regular.samePosition.includes(fast.id) && fast.samePosition.includes(regular.id))
  const a = replay(regular.moves), b = replay(fast.moves)
  assert.equal(positionKey(a.fen()), positionKey(b.fen()))
  assert.deepEqual(candidates(db, a).map(c => c.uci).sort(), candidates(db, b).map(c => c.uci).sort())
  assert.equal(a.undo().san, 'Bc4')
  assert.equal(b.undo().san, 'Qd2')
  assert.notEqual(positionKey(a.fen()), positionKey(b.fen()))
  const { game, ply } = studyGame(g, fast)
  assert.equal(ply, 8)
  assert.equal(game.moves[ply], 'c4')
  assert.equal(fast.moves[ply], 'Nc3')
})

test('each selected topic has a corresponding broadcast game with source and license in its PGN', () => {
  const topics = 'KA1 PI1 EN1 FN1 VN1 LD5 CA1 RE1 PT1 DU1 MD1 QG5 BN1 BK1 BP1 SI10 QG6 QG7 FR5 CK5 CK6 CK7 KI4 SD4 DA1 QG8'
  const records = read('data/sources/broadcasts.json')
  const sources = new Set()
  for (const id of topics.split(' ')) {
    const route = lines.find(l => l.id === id)
    const guide = db.guides.find(g => g.id === route.family)
    const { game, ply } = studyGame(guide, route)
    assert.equal(game.follows, id)
    assert.deepEqual(route.moves.slice(0, ply), game.moves.slice(0, ply))
    assert.equal(game.match.date, records[game.record].date)
    const pgn = matchPgn(game)
    assert.ok(pgn.includes('[Source "' + game.match.source + '"]'))
    assert.match(pgn, /\[License "https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/"\]/)
    sources.add(game.match.source)
  }
  assert.equal(sources.size, 26)
})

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
  for (const line of [...subset, ...[guide, ruy, scotch].flatMap(g => g.lines)]) {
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
  assert.deepEqual([seen.size, common, outside], [31, 122, 43])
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

test('guides cover every teaching move and connect only the representative lines to the book', () => {
  assert.deepEqual(db.guides.map(g => g.id), read('content/guides.json'))
  for (const family of db.guides) {
    const sizes = family.sections.map(s => family.lines.filter(l => l.section === s.id).length)
    if ([guide, ruy, scotch].includes(family)) assert.deepEqual(sizes, [4, 3, 1])
    else assert.ok(sizes[0] >= 3 && sizes[1] >= 2 && sizes[2] >= 1)
    assert.equal(guideMatch(db.guides, history(replay(family.root))).item.family, family.id)
  }
  for (const line of lines) {
    const game = new Chess()
    for (const [i, san] of line.moves.entries()) {
      if (line.section === 'routes') {
        assert.ok(candidates(db, game).some(c => c.san === san), line.id + ' missing ' + san)
      }
      assert.equal(game.move(san, { strict: true }).san, san)
      if (!line.annotated || i < line.annotated) {
        assert.ok(line.byStep[i + 1] || lookup(db, history(game)).note, line.id + ' ' + san)
      }
      if (line.section === 'routes') assert.ok(lookup(db, history(game)).note, line.id + ' ' + san)
    }
    const current = guideMatch(db.guides, history(game))
    assert.equal(current.item.family, line.family)
    assert.equal(current.cursor, line.moves.length)
  }
  assert.equal(guideMatch(db.guides, history(play('e4 e5 Nf3 Nc6'))), null)
  assert.equal(guideMatch(db.guides, history(play('e4 e5 Nf3 Nc6 Bc4 Nf6'))).item.id, 'I2')
  assert.equal(guideMatch(db.guides, history(play('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'))).item.id, 'R3')
  assert.equal(guideMatch(db.guides, history(play('e4 e5 Nf3 Nc6 d4 exd4 c3'))).item.id, 'S4')
})

test('Korean names, aliases, comparison tabs, players, ECO and SAN open the right guide', () => {
  for (const [family, key, id] of [
    [ruy, 'Spanish Game', 'R1'], [ruy, '베를린', 'R2'], [ruy, 'C69', 'R3'],
    [ruy, '오픈 스페니시', 'R4'], [ruy, 'e5 비교', 'RX1'], [ruy, '피셔', 'RG1'],
    [scotch, '미제스', 'S2'], [scotch, '스카치 갬빗', 'S3'], [scotch, 'Goring', 'S4'],
    [scotch, 'c6 교환', 'SX1'], [scotch, '카르포프', 'SG1'], [scotch, '3.d4 exd4 4.Bc4', 'S3'],
  ]) assert.equal(searchGuide(family, key)?.id, id, key)
  assert.equal(searchGuide(scotch, 'C69'), null)
  assert.equal(searchGuide(guide, '에반스 갬빗').id, 'I4')
  assert.equal(searchGuide(guide, 'Evans Gambit').id, 'I4')
  assert.equal(searchGuide(guide, '헝가리 디펜스').id, 'K3')
  assert.equal(searchGuide(guide, 'Ng5').id, 'K1')
  const game = searchGuide(guide, '칼센')
  assert.equal(game.start, 22)
  assert.deepEqual(game.moves.slice(21, 24), ['c6', 'd4', 'd5'])
  assert.equal(game.annotated, 24)
  assert.equal(game.shared, 6)
  assert.equal(game.moves.length, 119)
  assert.equal(game.moves.at(-1), 'Kc6')
  assert.ok(matchPgn(game).includes(db.references.broadcast.url))
  assert.ok(matchPgn(game).includes(game.licenseUrl))
  const evans = guide.lines.find(l => l.id === 'I4')
  assert.equal(replay(evans.moves, 12).moves().includes('cxd4'), false)
  assert.ok(!candidates(db, play('e4 e5 Nf3 Nc6 Bc4 Bc5')).some(c => c.san === 'Ng5'))
})

test('London move orders share a position but retain their own paths to the lesson', () => {
  const games = ['d4 Nf6 Nf3 d5 Bf4', 'd4 d5 Nf3 Nf6 Bf4'].map(play)
  const [a, b] = games.map(game => guideMatch(db.guides, history(game)))
  assert.equal(positionKey(games[0].fen()), positionKey(games[1].fen()))
  const choices = games.map(game => candidates(db, game).map(m => m.san))
  assert.deepEqual(new Set(choices[0]), new Set(choices[1]))
  assert.equal(choices[0].length, choices[1].length)
  assert.equal(a.item.id, 'LD2')
  assert.equal(b.item.id, 'LD4')
  for (const [i, match] of [a, b].entries()) {
    assert.deepEqual(match.item.moves.slice(0, match.cursor), games[i].history())
    assert.equal(choices[i][0], match.item.moves[match.cursor])
  }
  assert.equal(guideMatch(db.guides, history(play('d4 d5'))), null)
  assert.equal(guideMatch(db.guides, history(play('d4 d5 c4'))).item.family, 'queens-gambit')
  const fork = guideMatch(db.guides, history(play('d4 Nf6 Nf3 d5 Bf4 e6')))
  assert.equal(fork.item.id, 'LD2')
  assert.equal(fork.cursor, 5)
  assert.deepEqual(fork.item.moves.slice(0, fork.cursor), games[0].history())
  assert.equal(searchGuide(db.guides.find(g => g.id === 'queens-gambit'), '세미슬라브').id, 'QG4')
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

test('the championship games match the lesson, include the result and round-trip as full PGN', () => {
  for (const [family, id, end, last] of [[ruy, 'R1', 111, 'Rb1'], [scotch, 'S2', 203, 'Ke7']]) {
    const line = family.lines.find(l => l.match)
    const route = family.lines.find(l => l.id === id)
    assert.equal(line.follows, route.id)
    assert.deepEqual(line.moves.slice(0, route.moves.length), route.moves)
    assert.equal(line.moves.length, end)
    assert.equal(line.moves.at(-1), last)
    assert.ok(line.byStep[end])
    for (const stop of line.stops) {
      assert.ok(line.byStep[stop] || lookup(db, history(replay(line.moves, stop))).note)
    }
    const game = new Chess()
    game.loadPgn(matchPgn(line), { strict: true })
    assert.deepEqual(game.history(), line.moves)
    assert.equal(game.getHeaders().Result, '1-0')
    assert.equal(game.getHeaders().Round, String(line.match.round))
    if (id === 'S2') assert.equal(game.history()[117], 'exf4+')
  }
})

test('the six tactical examples contain engine-confirmed continuations without adding traps to the book', () => {
  const tactics = read('data/sources/ruy-scotch-tactics.json')
  const exercises = [...ruy.lines, ...scotch.lines].filter(l => ['exchange', 'trade'].includes(l.section))
  assert.equal(tactics.analyses.length, exercises.length)
  for (const branch of tactics.analyses) {
    const game = play(branch.path)
    assert.equal(positionKey(game.fen()), branch.fen)
    assert.equal(branch.lines.length, tactics.multiPV)
    for (const pv of branch.lines) {
      assert.equal(pv.depth, tactics.depth)
      play(branch.path + ' ' + pv.moves)
    }
    const example = exercises.find(l => l.moves.slice(0, game.history().length).join(' ') === branch.path)
    const response = example.moves[game.history().length]
    assert.ok(branch.lines.some(pv => pv.moves.split(' ')[0] === response), branch.path)
    if (branch.lines[0].mate) assert.ok(replay(example.moves).isCheckmate())
  }
  const beforeTrap = play('e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Nxc6 Qf6')
  assert.ok(!candidates(db, beforeTrap).some(m => m.san === 'Nxa7'))
  beforeTrap.move('Nxa7')
  assert.match(lookup(db, history(beforeTrap)).note, /f2/)
  beforeTrap.undo()
  assert.match(lookup(db, history(beforeTrap)).note, /메이트/)
  const open = ruy.lines.find(l => l.id === 'R4')
  assert.ok(replay(open.moves).moves({ verbose: true }).some(m => m.isEnPassant()))
})

test('draft and unapproved videos never enter the index', () => {
  const published = approvedVideos(read('content/videos.json'), lines)
  assert.deepEqual(db.videos, JSON.parse(JSON.stringify(published)))
  const row = { channel: 'unapproved', status: 'draft', line: 'I1' }
  assert.deepEqual(approvedVideos({ channels: [], videos: [row] }, lines), [])
  assert.throws(() => approvedVideos({ channels: [], videos: [{ ...row, status: 'reviewed' }] }, lines))
})

test('each guide has reviewed general lectures and each variation prefers its own chapter', () => {
  const missingKorean = []
  for (const g of db.guides) {
    const common = videosFor(db.videos, g.id)
    assert.ok(new Set(common.map(v => v.videoId)).size >= 2, g.id)
    if (!common.some(v => v.language === 'ko')) missingKorean.push(g.id)
    assert.ok(common.some(v => v.language === 'en'), g.id)
    for (const line of g.lines) {
      const list = videosFor(db.videos, g.id, line.id)
      assert.ok(list.every(v => v.line === line.id || v.family === g.id))
      assert.equal(new Set(list.map(v => v.videoId)).size, list.length, line.id)
      if (!line.videoPosition) continue
      assert.equal(list[0].line, line.id)
      const moves = history(replay(line.moves))
      const trigger = moves.findIndex(m => positionKey(m.after) === line.videoPosition)
      assert.ok(trigger >= 0)
      assert.equal(videoLine(g, moves.slice(0, trigger + 1)).id, line.id)
    }
  }
  assert.deepEqual(missingKorean, ['english', 'reti'])
})

test('lecture follows the played branch, resets on undo and shares transposed positions', () => {
  const path = 'e4 e5 Nf3 Nc6 Bc4'
  const links = s => videosFor(db.videos, guide.id, videoLine(guide, history(play(s)))?.id)
  assert.ok(links(path).every(v => !v.line))
  assert.equal(links(path + ' Bc5')[0].start, 337)
  assert.equal(links(path + ' Nf6')[0].start, 412)
  assert.equal(links(path + ' Nf6 Ng5 d5 exd5 Na5')[0].line, 'I2')
  const london = db.guides.find(g => g.id === 'london')
  for (const order of ['d4 d5 Nf3 Nf6 Bf4', 'd4 Nf6 Nf3 d5 Bf4']) {
    assert.equal(videoLine(london, history(play(order))).id, 'LD2')
  }
})
