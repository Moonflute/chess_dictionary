import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import Papa from 'papaparse'
import { candidates, lookup, search, searchIndex } from '../src/library.js'
import { moveKey, notation, play, positionKey, replay, seek, start } from '../src/position.js'

const read = name => readFileSync(name, 'utf8')
const data = JSON.parse(read('public/data/openings.json'))
const history = game => game.history({ verbose: true })
const common = ['e4', 'e5', 'Nf3', 'Nc6']

test('CSV retains all 20 original rows including commas and repeated starts', () => {
  const original = read('data/sources/legacy/openings_db.csv').trimEnd().split(/\r?\n/)
  const parsed = Papa.parse(read('public/openings_db.csv'), { skipEmptyLines: true })
  assert.deepEqual(parsed.errors, [])
  assert.equal(parsed.data.length, 21)
  for (const [i, row] of parsed.data.entries()) {
    assert.equal(row.length, 4)
    assert.equal(row.join(','), original[i])
  }
})

test('one e4 entry, named by position, with a complete Korean explanation', () => {
  const first = candidates(data, replay([]))
  assert.equal(first.filter(x => x.san === 'e4').length, 1)
  assert.equal(first[0].opening.name, "King's Pawn Game")
  const after = lookup(data, history(replay(['e4'])))
  assert.match(after.note, /d5, f5/)
  assert.equal(after.lastNamed.name, first[0].opening.name)
})

test('direct moves and catalog moves agree, seeking preserves history until branching', () => {
  const game = replay(common)
  const choices = candidates(data, game)
  assert.deepEqual(choices.slice(0, 3).map(c => c.san), ['Bc4', 'Bb5', 'd4'])
  const before = common.reduce(play, start)
  const italian = play(before, choices[0].san)
  const moved = game.move({ from: 'f1', to: 'c4' })
  assert.equal(moveKey(moved), choices[0].uci)
  assert.equal(game.fen(), replay(italian.moves).fen())
  const rewind = seek(italian, 4)
  assert.deepEqual(replay(rewind.moves, rewind.cursor).history(), common)
  assert.deepEqual(play(rewind, 'Bc4'), italian)
  const lopez = play(rewind, 'Bb5')
  assert.equal(notation(lopez.moves), '1. e4 e5 2. Nf3 Nc6 3. Bb5')
  assert.equal(lookup(data, history(replay(lopez.moves))).lastNamed.name, 'Ruy Lopez')
  assert.equal(italian.moves.at(-1), 'Bc4')
  assert.deepEqual(start, { moves: [], cursor: 0 })
})

test('transpositions share candidates, but not the previous move', () => {
  const left = replay([...common, 'Bc4', 'Bc5', 'd3', 'Nf6'])
  const right = replay([...common, 'Bc4', 'Nf6', 'd3', 'Bc5'])
  assert.equal(positionKey(left.fen()), positionKey(right.fen()))
  const moves = game => candidates(data, game).map(m => m.uci).sort()
  assert.ok(moves(left).length)
  assert.deepEqual(moves(left), moves(right))
  assert.notEqual(left.undo().san, right.undo().san)
  assert.notEqual(positionKey(left.fen()), positionKey(right.fen()))
})

test('castling rights and a legal en passant capture affect position matching', () => {
  const game = replay(['e4', 'a6', 'e5', 'd5'])
  const key = positionKey(game.fen())
  assert.ok(key.endsWith(' d6'))
  assert.notEqual(positionKey(game.fen().replace('d6', '-')), key)
  assert.notEqual(positionKey(game.fen().replace('KQkq', '-')), key)
  assert.equal(positionKey(replay(['e4']).fen()).split(' ').at(-1), '-')
})

test('all six lessons have legal, annotated moves and reachable graph nodes', () => {
  assert.equal(data.lessons.length, 6)
  const unique = new Set()
  for (const { moves } of data.lessons) {
    const game = replay([])
    for (const san of moves) {
      const from = positionKey(game.fen())
      const move = game.move(san, { strict: true })
      const edge = data.positions[from].next[moveKey(move)]
      assert.equal(edge.target, positionKey(game.fen()))
      assert.ok(lookup(data, history(game)).note, game.history().join(' '))
      unique.add(from + ' ' + moveKey(move))
    }
  }
  assert.equal(unique.size, 69)
})

test('off-book mistakes and their replies are legal and get separate notes', () => {
  const lines = [
    ['Bc4 Bc5 Ng5', 'Qxg5'], ['Bc4 Be7 Ng5', 'Bxg5'], ['Bb5 a6 Bxc6 dxc6 Nxe5', 'Qd4'],
  ]
  for (const [prefix, reply] of lines) {
    const g = replay([...common, ...prefix.split(' ')])
    assert.ok(lookup(data, history(g)).note.includes(reply))
    assert.equal(g.move(reply, { strict: true }).san, reply)
  }
  assert.throws(() => replay(['e5']))
})

test('search covers Korean aliases, accents, ECO, SAN and full source count', () => {
  const index = searchIndex(data)
  assert.equal(search(index, '').filter(r => !r.id).length, 3865)
  for (const q of ['스페인 오프닝', '루이 로페즈', 'Ruy López', 'C60', '1.e4 e5 2.Nf3 Nc6 3.Bb5']) {
    assert.ok(search(index, q).some(r => r.name === 'Ruy Lopez'), q)
  }
  assert.equal(search(index, '스카치').filter(r => r.id).length, 2)
  assert.ok(search(index, 'C69').every(row => row.eco === 'C69'))
})
