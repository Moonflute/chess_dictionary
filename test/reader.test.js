import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_POSITION } from 'chess.js'
import {
  boardAt, checkSetup, editMarks, entriesFor, lineOf, locationOf, mergeFields, moveBoard,
  numberedMove, pageChange, patchFields, piecesAt, replayBoard, setupFen, startingBoard, valueOf,
} from '../src/reader/study.js'
import { readRecord, synchronize } from '../src/reader/sync.js'
import { scope } from '../src/reader/drive.js'

const play = (board, san) => moveBoard(board, { type: 'play', san })
const save = board => moveBoard(board, { type: 'save' })
const restore = board => moveBoard(board, { type: 'return' })
const book = { id: 'a'.repeat(64), name: 'Book', count: 50, fields: {} }

test('square highlights and arrows can be recolored, toggled and cleared for just one position', () => {
  const red = '#ee647c', blue = '#4489ee'
  const line = play(save(startingBoard), 'e4')
  const position = replayBoard(line).fen()
  const previous = editMarks([], DEFAULT_POSITION, 'g1f3', red)
  const highlighted = editMarks(previous, position, 'e4e4', blue)
  const both = editMarks(highlighted, position, 'g1f3', blue)
  const changed = editMarks(both, position, 'g1f3', red)
  assert.equal(both.at(-1).color, blue)
  assert.equal(changed.length, 3)
  assert.deepEqual(editMarks(changed, position, 'g1f3', red), highlighted)
  assert.deepEqual(editMarks(changed, position), previous)
  const board = { ...line, shapes: changed }
  const fields = { 'board:1': { at: 123, value: board } }
  const synced = readRecord({ ...book, schema: 1, fileId: 'pdf', fields }, book.id)
  const flipped = moveBoard(boardAt(synced, 1), { type: 'flip' })
  assert.deepEqual(flipped.shapes, changed)
  assert.deepEqual(restore(flipped).shapes, changed)
  assert.deepEqual(restore(flipped).moves, ['e4'])
  assert.equal(restore(flipped).cursor, 0)
})

test('a black-to-move edited position retains its number through undo, promotion and redo', () => {
  const fen = '4k3/8/8/8/8/8/1p6/4K3 b - - 0 37'
  const initial = moveBoard(startingBoard, { type: 'edit', fen: checkSetup(fen) })
  const line = play(save(initial), 'b1=Q+')
  assert.equal(numberedMove(fen, line.moves[0], 0), '37... b1=Q+')
  assert.equal(numberedMove(fen, 'Ke2', 1), '38. Ke2')
  assert.equal(replayBoard(line).get('b1').type, 'q')
  assert.equal(replayBoard(restore(line)).fen(), fen)
  assert.equal(replayBoard(moveBoard(restore(line), { type: 'seek', cursor: 1 })).fen(), replayBoard(line).fen())
})

test('a saved position survives alternative moves, flipping and replacing the entire board', () => {
  const base = save(play(play(startingBoard, 'e4'), 'e5'))
  const trial = play(moveBoard(base, { type: 'seek', cursor: 1 }), 'c5')
  assert.deepEqual(trial.moves, ['e4', 'c5'])
  assert.deepEqual(restore(trial).moves, ['e4', 'e5'])
  const edited = moveBoard(trial, { type: 'edit', fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' })
  const back = restore(moveBoard(edited, { type: 'flip' }))
  assert.equal(back.orientation, 'black')
  assert.equal(replayBoard(back).fen(), replayBoard(base).fen())
})

test('position editing validates kings, checks and castling rights', () => {
  assert.equal(checkSetup(setupFen(piecesAt(DEFAULT_POSITION), 'w', 'KQkq')), DEFAULT_POSITION)
  assert.throws(() => checkSetup(setupFen({}, 'w', '')))
  assert.throws(() => checkSetup('8/8/8/8/8/8/4k3/4K3 w - - 0 1'))
  assert.throws(() => checkSetup('4k3/8/8/8/8/8/8/4K3 w K - 0 1'))
  assert.throws(() => checkSetup('4k3/8/8/8/8/8/8/4R2K w - - 0 1'))
})

test('a new page continues play and previous pages, bookmarks and position notes stay independent', () => {
  const board = save(play(startingBoard, 'e4'))
  const key = 'note:1:' + replayBoard(board).fen()
  let next = patchFields(book, { 'board:1': board, [key]: { text: 'center', line: lineOf(board) }, 'mark:1': true })
  next = patchFields(next, pageChange(next, 2, .42))
  assert.deepEqual(locationOf(next), { page: 2, offset: .42 })
  assert.equal(boardAt(next, 2).cursor, 1)
  next = patchFields(next, { 'board:2': play(boardAt(next, 2), 'e5'), 'memo:2': 'idea' })
  next = patchFields(next, pageChange(next, 1))
  assert.equal(boardAt(next, 1).cursor, 1)
  assert.equal(boardAt(next, 2).cursor, 2)
  assert.equal(entriesFor(next)[0].notes[0].text, 'center')
  const cleared = patchFields(next, { [key]: null, 'mark:1': false })
  assert.equal(entriesFor(cleared)[0].notes.length, 0)
  assert.equal(valueOf(cleared, 'mark:1'), false)
})

test('merge converges for changes on two devices, including deletion and equal-clock edits', () => {
  const first = patchFields(book, { 'memo:1': 'old', 'mark:3': true }, 1)
  const a = patchFields(first, { 'memo:1': 'new', 'memo:2': 'A' }, 4)
  const b = patchFields(first, { 'mark:3': false, 'memo:2': 'B' }, 4)
  const merged = mergeFields(a.fields, b.fields)
  assert.deepEqual(merged, mergeFields(b.fields, a.fields))
  assert.equal(merged['memo:1'].value, 'new')
  assert.equal(merged['mark:3'].value, false)
})

test('invalid hand-edited Drive data cannot crash the viewer', () => {
  const record = patchFields({ ...book, schema: 1, fileId: 'g123' }, {
    current: { page: 900, offset: 0 }, 'board:2': { ...startingBoard, moves: ['invalid'] },
    'memo:3': 'intact', 'memo:4': {}, 'note:3:x': { text: 'old', line: {} },
  })
  assert.deepEqual(Object.keys(readRecord(record, record.id).fields), ['memo:3'])
  assert.throws(() => readRecord(record, 'wrong'))
})

test('Drive uses drive.file for books and does not upload an original again for a note', async () => {
  assert.equal(scope, 'https://www.googleapis.com/auth/drive.file')
  const files = []
  let uploads = 0
  function client() {
    return {
      versions: new Map(), list: async () => files, folders: async () => ({ study: 'study', books: 'books' }),
      download: async id => ({ json: async () => files.find(f => f.id === id).data }),
      addPdf: async () => { uploads++; return 'pdf' },
      write: async (book, device, existing) => {
        const file = existing || { id: device, version: 0, appProperties: { kind: 'record', device, book: book.id } }
        if (!existing) files.push(file)
        file.version++
        file.data = JSON.parse(JSON.stringify({ ...book, schema: 1 }))
      },
    }
  }
  function local(initial) {
    let current = initial
    return {
      find: () => current, dirty: () => current?.dirty ? [current.id] : [], file: async () => new Blob(),
      persist: async book => { current = book },
      change: (field, value) => { current = patchFields({ ...current, dirty: true }, { [field]: value }) },
    }
  }
  const pc = local(book), phone = local(), a = client(), b = client()
  pc.change('board:20', save(play(startingBoard, 'd4')))
  await synchronize(a, 'pc', pc)
  await synchronize(b, 'phone', phone)
  assert.equal(boardAt(phone.find(), 20).cursor, 1)
  phone.change('memo:20', 'mobile')
  pc.change('memo:4', 'desktop')
  await synchronize(b, 'phone', phone)
  await synchronize(a, 'pc', pc)
  await synchronize(b, 'phone', phone)
  assert.equal(valueOf(pc.find(), 'memo:20'), 'mobile')
  assert.equal(valueOf(phone.find(), 'memo:4'), 'desktop')
  assert.equal(uploads, 1)
  assert.equal(files.length, 2)
})

test('unauthorized writes and edits during upload leave local edits pending', async () => {
  let updated = { ...book, dirty: true, fileId: 'file' }
  const store = { dirty: () => [book.id], find: () => updated, persist: async b => { updated = b } }
  const drive = { list: async () => [], folders: () => ({}), write: async () => { throw Error('401') } }
  await assert.rejects(synchronize(drive, 'phone', store), /401/)
  assert.equal(updated.dirty, true)
  drive.write = async () => { updated = patchFields(updated, { 'memo:6': 'while uploading' }) }
  await synchronize(drive, 'phone', store)
  assert.equal(updated.dirty, true)
  assert.equal(valueOf(updated, 'memo:6'), 'while uploading')
})

test('visiting a position note keeps the later part of the same variation available', () => {
  const first = play(startingBoard, 'e4')
  const later = play(play(first, 'c5'), 'Nf3')
  const atNote = moveBoard(later, { type: 'note', line: lineOf(first) })
  assert.equal(atNote.cursor, 1)
  assert.deepEqual(atNote.moves, later.moves)
})
