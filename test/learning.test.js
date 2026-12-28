import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Chess, DEFAULT_POSITION } from 'chess.js'
import { readInfo, verdict } from '../src/learning/engine.js'
import { backup, restore } from '../src/learning/backup.js'
import { cardsFor, dayKey, monthStats, schedule, validInk } from '../src/learning/records.js'
import { locate, locateBoards, classifier, decode, piecesFrom } from '../src/learning/recognition.js'
import { startingBoard, patchFields, entriesFor, mergeFields, moveBoard } from '../src/reader/study.js'
import { readRecord } from '../src/reader/sync.js'

const book = { id:'a'.repeat(64), count:5, fields:{}, name:'Example', fileId:'book123' }
const stroke = { tool:'pen', color:'#1b3038', points:[[10,720],[752,840],[10000,0]] }
const card = { fen:DEFAULT_POSITION, moves:['e4','e5','Nf3'], cursor:0, prompt:'Opening' }
const at = new Date(2026, 11, 31, 20, 15).getTime()

test('ink persists separate strokes from two devices and a tombstone removes only the erased stroke', () => {
  const local = patchFields(book,{ 'ink:3:first':stroke },1)
  const remote = patchFields(book,{ 'ink:3:second':{ ...stroke, tool:'highlight' } },2)
  const combined = { ...book, fields:mergeFields(local.fields,remote.fields) }
  assert.equal(entriesFor(combined)[0].ink,2)
  const erased = patchFields(combined,{ 'ink:3:first':null },3)
  assert.equal(entriesFor({ fields:mergeFields(erased.fields,local.fields) })[0].ink,1)
  assert.equal(validInk({ ...stroke, points:[[0,10001]] }),false)
  assert.equal(validInk({ ...stroke, points:[[0,NaN]] }),false)
  assert.equal(validInk({ ...stroke, color:'url(https://example.org)' }),false)
})

test('Drive reader preserves the new fields, ignores bad coordinates, impossible solutions and invalid page numbers', () => {
  const data = patchFields(book, {
    'ink:1:a':stroke, 'ink:1:b':{ ...stroke,tool:'unknown' }, 'ink:1:c':null, 'ink:8:a':stroke,
    'quiz:1:q':card, 'quiz:1:empty':{ ...card,moves:[] }, 'quiz:1:no':{ ...card,moves:['e5'] },
    'answer:1:q:try':false, 'view:wide':{ zoom:1.5,ratio:45,trim:true },
    'view:vertical':{ zoom:-1,ratio:30 }, bookmeta:{ status:'reading', tags:'tactics' },
    'activity:2026-11-01:test':{ seconds:60,pages:[1,2] }, 'activity:2026-11-02:test':{ seconds:56,pages:[0] },
  })
  const actual = readRecord({ ...data,schema:1 },book.id)
  assert.deepEqual(Object.keys(actual.fields),['ink:1:a','ink:1:c','quiz:1:q','answer:1:q:try','view:wide','bookmeta','activity:2026-11-01:test'])
})

test('backup merges newer edits by existing book hash and never moves private file links', async () => {
  const data = backup([patchFields(book,{ 'ink:1:a':stroke, 'memo:2':'old' }, 100), { linked:true }])
  assert.equal(data.books.length,1)
  assert.equal(data.books[0].fileId,undefined)
  let target = patchFields({ ...book,fileId:'original' },{ 'memo:2':'latest' },200)
  const shelf = { find:id => id === book.id && target, persist:value => { target = value }, schedule:()=>{} }
  data.books.push({ ...data.books[0],id:'c'.repeat(64) })
  assert.deepEqual(await restore(shelf,data),{ matched:1, skipped:1 })
  assert.deepEqual(target.fields['ink:1:a'].value,stroke)
  assert.equal(target.fields['memo:2'].value,'latest')
  assert.equal(target.fileId,'original')
  await assert.rejects(restore(shelf,{}))
})

test('variations remain available after branching, switching and reopening a book', () => {
  const initial = { ...startingBoard, moves:['e4','e5','Nf3'], cursor:1 }
  const changed = moveBoard(initial,{ type:'play',san:'c5' })
  assert.deepEqual(changed.moves,['e4','c5'])
  assert.deepEqual(changed.branches[0].moves,initial.moves)
  const row = readRecord({ ...patchFields(book,{ 'board:3':changed }),schema:1 },book.id)
  const board = row.fields['board:3'].value
  const restored = moveBoard(board,{ type:'branch',line:board.branches[0] })
  assert.deepEqual(restored.moves,initial.moves)
  assert.deepEqual(restored.branches.map(b => b.moves),[changed.moves])
})

test('local calendar review intervals, reset after mistakes and cross-device attempts', () => {
  const history = []
  for (const [i,days] of [1,3,7,14,14].entries()) {
    history.push({ at:at+i, correct:true })
    assert.equal(schedule(history).due,new Date(2026,11,31+days).getTime())
  }
  let current = patchFields(book,{ 'quiz:2:q':card,'answer:2:q:one':true },at)
  current = patchFields(current,{ 'answer:2:q:two':false },at+5000)
  const [quiz] = cardsFor([current])
  assert.equal(quiz.streak,0)
  assert.equal(quiz.due,at+5000)
  assert.equal(quiz.page,2)
  assert.equal(quiz.history.length,2)
  assert.equal(cardsFor([patchFields(current,{ 'quiz:2:q':null })]).length,0)
  assert.equal(dayKey(new Date(at)),'2026-12-31')
})

test('monthly statistics count unique pages per book and attempts across devices', () => {
  const one = patchFields(book,{
    'activity:2026-12-31:a':{ seconds:300,pages:[1,2] },
    'activity:2026-12-31:b':{ seconds:120,pages:[2,3] },
    'activity:2026-11-30:a':{ seconds:400,pages:[4] },
    'answer:2:q:t1':true, 'answer:2:q:t2':false,
  },at)
  const two = patchFields({ ...book,id:'b'.repeat(64) },{ 'activity:2026-12-30:a':{ seconds:10,pages:[2] } },at)
  const stats = monthStats([one,two],'2026-12')
  assert.deepEqual([stats.seconds,stats.pages,stats.correct,stats.solved],[430,4,1,2])
  assert.equal(stats.days['2026-12-31'].pages.size,3)
})

test('engine scores stay relative to White and illegal UCI lines never reach the board', () => {
  const game = new Chess()
  const before = readInfo('info depth 12 multipv 1 score cp 46 pv e2e4 e7e5 g1f3',game.fen())
  assert.deepEqual(before.moves,['e4','e5','Nf3'])
  const move = game.move('f3')
  const after = readInfo('info depth 12 multipv 2 score cp 180 pv e7e5 g2g4 d8h4',game.fen())
  assert.equal(after.label,'-1.80')
  assert.equal(after.moves.at(-1),'Qh4#')
  assert.equal(verdict(before,after,move),'큰 실수')
  assert.equal(readInfo('info depth 4 score mate 2 pv e7e5',game.fen()).label,'−M2')
  assert.equal(readInfo('info depth 3 score cp 1 pv e2e5',game.fen()),undefined)
  assert.equal(readInfo('info depth 12 score cp 20 lowerbound pv e7e5',game.fen()),undefined)
})

test('automatic detection ignores blank pages, rows of text and table borders', () => {
  const w = 160, h = 208
  const pixels = new Uint8Array(w*h).fill(255)
  assert.deepEqual(locateBoards(pixels,w,h),[])
  for (let y=10; y<198; y++) for (let x=8; x<152; x++) {
    const ink = y<90 ? y%9<5 && x%5<3 && (x*y)%7<5 : x%12===0 || y%12===0
    if (ink) pixels[y*w+x] = 40
  }
  assert.deepEqual(locateBoards(pixels,w,h),[])
})

test('automatic detection returns one hit per board in reading order across sizes and patterns', () => {
  const w = 224, h = 308
  const pixels = new Uint8Array(w*h).fill(255)
  const expected = [[14,36,96],[140,32,64],[52,157,136]]
  for (const [i,[left,top,side]] of expected.entries()) {
    const cell = side/8
    for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
      const dark = (Math.floor(x/cell) + Math.floor(y/cell))%2
      const hatch = (x+y)%3 ? 200 : 48
      const piece = y<2*cell && Math.hypot(x%cell-cell/2,y%cell-cell/2)<cell*.31
      pixels[(top+y)*w+left+x] = piece ? 20 : dark ? (i===0 ? hatch : 135) : 248
    }
  }
  const boxes = locateBoards(pixels,w,h)
  assert.equal(boxes.length,expected.length)
  for (const [i,{ x,y,size }] of boxes.entries()) {
    const [left,top,side] = expected[i]
    assert.ok(Math.abs(x-left)<2 && Math.abs(y-top)<2 && Math.abs(size-side)<2)
  }
})

test('hatching cannot shift the crop one file or rank or split a board into smaller grids', () => {
  const w = 160, h = 200
  for (const side of [88,108]) {
    const pixels = new Uint8Array(w*h).fill(255)
    for (let y=0; y<side; y++) for (let x=0; x<side; x++) {
      const dark = (Math.floor(8*x/side)+Math.floor(8*y/side))%2
      pixels[(y+29)*w+x+15] = dark ? ((x+y)%4 ? 213 : 90) : 250
    }
    const boxes = locateBoards(pixels,w,h)
    assert.equal(boxes.length,1)
    const [{ x,y,size }] = boxes
    assert.ok(Math.abs(x-15)<2 && Math.abs(y-29)<2 && Math.abs(size-side)<2)
  }
})

test('checker grid locator, local quantized model and both orientations', () => {
  const w = 100, h = 120
  const pixels = new Uint8Array(w*h).fill(255)
  assert.equal(locate(pixels,w,h),null)
  for (let y=0; y<80; y++) for (let x=0; x<80; x++) {
    pixels[(y+17)*w+x+12] = (Math.floor(x/10)+Math.floor(y/10))%2 ? 130 : 245
  }
  const box = locate(pixels,w,h)
  assert.ok(Math.abs(box.x-12)<2 && Math.abs(box.y-17)<2 && Math.abs(box.size-80)<2)
  const model = readFileSync('src/learning/pieces.bin')
  const cells = decode(new Uint8Array(320*320).fill(240),classifier(Uint8Array.from(model).buffer))
  assert.equal(cells.length,64)
  assert.ok(cells.every(c => c.symbol === '.'))
  cells[0] = { symbol:'R',score:.7 }
  assert.equal(piecesFrom(cells,false).pieces.a8,'R')
  assert.deepEqual(piecesFrom(cells,true).unsure,['h1'])
})
