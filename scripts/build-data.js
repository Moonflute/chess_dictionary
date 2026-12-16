import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { Chess } from 'chess.js'
import Papa from 'papaparse'
import { positionKey, moveKey, replay } from '../src/position.js'
import { buildStudy, checkedRapid, checkTactics } from './build-study.js'

const read = file => readFileSync(file, 'utf8')
const dir = 'data/sources/lichess/'
const { source, license, sha256 } = JSON.parse(read(dir + 'source.json'))
const positions = {}
const openings = []
const root = new Chess().fen()
const node = fen => positions[positionKey(fen)] ??= { next: {} }
const transitions = new Map()

// Keep the position graph separate from the ordered SAN sequence of each line.
function insert(moves) {
  let fen = root
  for (const san of moves) {
    // A validated SAN step can be shared across all lines reaching this position.
    const cacheKey = positionKey(fen) + ' ' + san
    if (transitions.has(cacheKey)) {
      fen = transitions.get(cacheKey)
      continue
    }
    const from = node(fen)
    const game = new Chess(fen)
    const move = game.move(san, { strict: true })
    assert.equal(move.san, san)
    const uci = moveKey(move)
    fen = game.fen()
    const target = positionKey(fen)
    if (from.next[uci]) assert.equal(from.next[uci].target, target)
    else from.next[uci] = { san, target }
    transitions.set(cacheKey, fen)
  }
  return node(fen)
}

function parse(file, delimiter) {
  const result = Papa.parse(read(file), { header: true, delimiter, skipEmptyLines: true })
  assert.deepEqual(result.errors, [], file + ' ' + JSON.stringify(result.errors.slice(0, 2)))
  return result.data
}

for (const [file, hash] of Object.entries(sha256)) {
  const path = dir + file
  assert.equal(createHash('sha256').update(read(path)).digest('hex'), hash, file)
  for (const { eco, name, pgn } of parse(path, '\t')) {
    const moves = pgn.replace(/\d+\. /g, '').split(' ')
    try {
      const end = insert(moves)
      assert.equal(end.index, undefined)
      end.index = openings.length
      openings.push({ eco, name, moves })
    } catch (err) {
      throw new Error(path + ' ' + pgn, { cause: err })
    }
  }
}

function counts() {
  const sizes = Object.values(positions).map(row => Object.keys(row.next).length)
  return [openings.length, sizes.length, sizes.reduce((a, n) => a + n, 0), sizes.filter(n => n > 1).length]
}
const original = counts()
assert.deepEqual(original, [3865, 7983, 8192, 1284], 'Pinned opening data changed')
console.log('Lichess [lines, positions, moves, forks]', original)

const lessons = JSON.parse(read('content/lessons.json')).map(row => {
  const moves = row.moves.split(' ')
  insert(moves)
  return { ...row, moves }
})
assert.equal(counts()[2] - original[2], 8)
const legacy = parse('public/openings_db.csv', ',')
for (const row of legacy) {
  const before = row.PGN_Sequence.replace(/\d+\. /g, '').split(' ').filter(Boolean)
  const game = replay(before)
  const current = node(game.fen())
  const move = game.move(row.Move.split(' ').at(-1), { strict: true })
  const edge = current.next[moveKey(move)]
  assert.ok(edge && row.Explanation.trim(), JSON.stringify(row))
  // Shared starting moves have multiple source rows. No opening label is inferred here.
  edge.note ??= row.Explanation
}

// Keep sequence-specific commentary out of the shared transposition graph.
const notes = {}
const byLesson = JSON.parse(read('content/notes.json'))
for (const [id, items] of Object.entries(byLesson)) {
  const { moves } = lessons.find(item => item.id === id)
  for (const [key, text] of Object.entries(items)) {
    const [ply, san] = key.split(' ')
    assert.equal(moves[Number(ply) - 1], san, id + ' ' + key)
    const path = moves.slice(0, Number(ply)).join(' ')
    assert.ok(text.trim() && !notes[path], path)
    notes[path] = text
  }
}

const output = 'public/data/openings.json'
const rapid = checkedRapid()
const study = buildStudy(lessons, positions, rapid)
console.log('Study families', study.guides.length, 'Engine positions', checkTactics())
// A tactical note can follow the exact sequence without adding the mistake to the book.
for (const line of study.guides.flatMap(g => g.lines)) {
  if (line.section === 'game') continue
  if (line.section === 'routes') insert(line.moves)
  for (const [ply, text] of Object.entries(line.byStep)) {
    const key = line.moves.slice(0, Number(ply)).join(' ')
    notes[key] ??= text
  }
}
const json = JSON.stringify({ source, license, openings, positions, lessons, notes, ...study, rapid })
if (process.argv.includes('--check')) {
  assert.equal(read(output) === json, true, 'Run npm run data:build to refresh the index')
} else {
  mkdirSync('public/data', { recursive: true })
  writeFileSync(output + '.tmp', json)
  renameSync(output + '.tmp', output)
}
console.log('With lessons', counts(), 'CSV rows', legacy.length)
