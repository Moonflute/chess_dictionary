import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Chess } from 'chess.js'
import { answer, begin, limitOf, readProgress, recordResult } from '../src/practice.js'
import { approvedVideos, validateVideos } from '../scripts/build-study.js'
import { lookup } from '../src/library.js'
import { replay } from '../src/position.js'

const db = JSON.parse(readFileSync('public/data/openings.json', 'utf8'))
const lines = db.guides.flatMap(g => g.lines)
const london = lines.find(l => l.id === 'LD2')

test('every exercise completes with legal moves on either side and never enters the unannotated game', () => {
  for (const line of lines) {
    const game = new Chess()
    const count = limitOf(line)
    for (const move of line.moves.slice(0, count)) {
      game.move(move, { strict: true })
      const ply = game.history().length
      assert.ok(line.byStep[ply] || lookup(db, game.history({ verbose: true })).note, line.id + ' ' + move)
    }
    for (const side of ['white', 'black', 'both']) {
      let session = begin(line, side)
      const questions = session.questions
      assert.equal(questions.length, side === 'both' ? count : side === 'white' ? Math.ceil(count / 2) : Math.floor(count / 2))
      for (const ply of questions) {
        assert.equal(session.cursor, ply)
        if (side !== 'both') assert.equal(ply % 2, side === 'white' ? 0 : 1)
        assert.equal(session.done, false)
        session = answer(line, session, line.moves[ply])
      }
      assert.equal(session.cursor, count)
      assert.equal(session.done, true)
      assert.deepEqual(session.missed, [])
      assert.equal(answer(line, session, null), session)
      assert.equal(begin(line, side, { from: count }), null)
    }
  }
})

test('hints and mismatches mark one position, without branching or consuming the move', () => {
  const study = { item: london, cursor: 5, moves: london.moves.slice() }
  const fen = replay(study.moves, study.cursor).fen()
  const start = begin(london, 'black', { from: study.cursor })
  const wrong = answer(london, start, 'Bf5')
  assert.equal(wrong.wrong, 'Bf5')
  assert.equal(wrong.cursor, 5)
  const hint = answer(london, wrong, null)
  assert.equal(hint.hint, true)
  assert.deepEqual(hint.missed, [5])
  const next = answer(london, hint, 'c5')
  assert.equal(next.cursor, 7)
  assert.equal(next.wrong, '')
  assert.equal(next.hint, false)
  assert.equal(next.last, 5)
  assert.deepEqual(start.missed, [])
  assert.equal(replay(study.moves, study.cursor).fen(), fen)
  assert.equal(recordResult(undefined, next), undefined)
})

test('persist only guide IDs and counts, and re-test the missed positions even across colors', () => {
  let session = begin(london, 'black', { from: 9 })
  session = answer(london, session, null)
  session = answer(london, session, london.moves[9])
  session = answer(london, session, london.moves[11])
  const result = recordResult({ saved: true, missed: [2, 11] }, session)
  assert.deepEqual(result, { saved: true, total: 2, correct: 1, rounds: 1, missed: [2, 9] })
  const restored = readProgress(JSON.stringify({
    LD2: { ...result, missed: [2, 9, 2, -1, '3', 99] }, removed: result,
  }), db.guides)
  assert.deepEqual(restored, { LD2: result })
  let retry = begin(london, 'both', { retry: result.missed })
  assert.equal(retry.cursor, 2)
  retry = answer(london, retry, london.moves[2])
  assert.equal(retry.cursor, 9)
  retry = answer(london, retry, london.moves[9])
  assert.equal(retry.cursor, 10)
  assert.equal(retry.done, true)
  assert.deepEqual(recordResult(result, retry), { saved: true, rounds: 2, total: 2, correct: 2, missed: [] })
  assert.equal(begin(london, 'white', { retry: [9] }), null)
})

test('reviewed lectures target one family or line, and draft checks cannot promote a video', () => {
  const channels = [{ id: 'UC' + 'a'.repeat(22), name: '테스트' }]
  const draft = { family: 'london', channel: channels[0].id, videoId: 'a'.repeat(11),
    title: '예시', checked: '2026-12-16', point: 'Bf4', status: 'draft' }
  const source = { channels, videos: [draft] }
  validateVideos(source, lines)
  assert.deepEqual(approvedVideos(source, lines), [])
  assert.equal(draft.status, 'draft')
  const overview = { ...draft, status: 'reviewed' }
  const chapter = { ...overview, family: undefined, line: 'LD2', start: 68 }
  const published = approvedVideos({ channels, videos: [overview, chapter] }, lines)
  assert.equal(published[0].family, 'london')
  assert.equal(published[1].line, 'LD2')
  assert.ok(published[1].url.endsWith('&t=68s'))
  for (const bad of [{ line: 'LD2' }, { family: 'missing' }, { start: -1 }, { videoId: '../' }, { checked: '2026-02-30' }]) {
    assert.throws(() => approvedVideos({ channels, videos: [{ ...overview, ...bad }] }, lines))
  }
  assert.throws(() => approvedVideos({ channels, videos: [overview, overview] }, lines))
})
