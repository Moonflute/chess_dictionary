import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_POSITION } from 'chess.js'
import { keepPreview, moveText, parseNotation, playable, previewAt, startingPoints } from '../src/reader/notation.js'
import { moveBoard, replayBoard, startingBoard } from '../src/reader/study.js'
import { pageNotation, ocrNotation } from '../src/reader/pageText.js'

const endgame = '5B2/8/8/6K1/8/8/p1k5/8 b - - 0 1'
test('black starts, promotion and Korean prose between moves retain the printed move numbers',()=>{
  const lines = parseNotation('흑 차례\n1…a1=Q! 여기서 백은 g5 킹과 f8 비숍의 다음 수를 찾는다.\n2.Bd6 Kd3')
  const [line] = playable(lines,endgame)
  assert.deepEqual(line.moves,['a1=Q','Bd6','Kd3'])
  assert.equal(moveText(line,0),'1... a1=Q')
  assert.equal(moveText(line,1),'2. Bd6')
  assert.equal(playable(lines,DEFAULT_POSITION)[0].moves.length,0)
  assert.equal(previewAt(startingPoints(startingBoard,[])[0],lines,lines[0].tokens[0].id),null)
})

test('parenthetical alternatives, nested branches, separate openings, figurines and castling',()=>{
  const text = '1.e4 e5 2.♘f3 ♞c6 (2...d6 3.d4 (3.Bc4)) 3.Bb5 a6 4.Ba4 Nf6 5.0-0! \n1. d4 d5 2. c4'
  const lines = parseNotation(text)
  const played = playable(lines,DEFAULT_POSITION)
  assert.deepEqual(played.map(l=>l.moves.join(' ')),[
    'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O','e4 e5 Nf3 d6 d4','e4 e5 Nf3 d6 Bc4','d4 d5 c4',
  ])
  assert.deepEqual(played.map(l=>l.fork),[0,3,4,0])
  const preview = previewAt(startingPoints(startingBoard,[])[0],lines,text.indexOf('2...d6'))
  assert.equal(preview.index,1)
  assert.equal(preview.step,4)
  assert.equal(replayBoard(keepPreview(preview)).get('d6').type,'p')
  assert.deepEqual(parseNotation('a2 폰은 b3으로 진행할 수 없습니다. 49쪽'),[])
})

test('illegal moves stop playback without overwriting the current position or saved variation',()=>{
  const current = { ...startingBoard,moves:['e4','e5','Nf3'],cursor:1 }
  const points = startingPoints(current,[{ fen:endgame,orientation:'black' }])
  assert.equal(points.length,3)
  const lines = parseNotation('1... c5 2. Nf3 Qh4 3. d4')
  const line = playable(lines,points[0].fen)[0]
  assert.deepEqual(line.moves,['c5','Nf3'])
  assert.match(line.error,/Qh4/)
  assert.equal(previewAt(points[0],lines,lines[0].tokens[2].id),null)
  const preview = previewAt(points[0],lines,lines[0].tokens[0].id)
  const kept = moveBoard(current,{ type:'branch',line:keepPreview(preview) })
  assert.deepEqual(kept.moves,['e4','c5','Nf3'])
  assert.equal(kept.cursor,2)
  assert.deepEqual(current.moves,['e4','e5','Nf3'])
  assert.deepEqual(kept.branches[0].moves,current.moves)
  assert.equal(kept.branches[0].cursor,1)
})

test('a move split across PDF runs has page-relative links, variations do not duplicate their prefix',()=>{
  const h=.02,y=.15
  const data = pageNotation([{ str:'1. ',x:.08,w:.02,y,h },{ str:'e',x:.1,w:.02,y,h },
    { str:'4 e5',x:.12,w:.08,y,h },{ str:'(1... c5)',x:.22,w:.18,y,h }])
  assert.equal(data.lines.length,2)
  assert.deepEqual(data.links.map(l=>l.san),['e4','e4','e5','c5'])
  assert.equal(data.links[0].id,data.links[1].id)
  assert.equal(data.links[0].x,.1)
  assert.equal(data.links[2].x,.16)
  const scan = ocrNotation([{ paragraphs:[{ lines:[{ words:[
    { text:'1.',bbox:{ x0:20,x1:30,y0:10,y1:21 } },
    { text:'d4',bbox:{ x0:35,x1:52,y0:10,y1:21 } },
    { text:'d5',bbox:{ x0:58,x1:76,y0:10,y1:21 } },
  ] }] }] }],200,500)
  assert.deepEqual(scan.links.map(l=>l.san),['d4','d5'])
  assert.equal(scan.links[0].x,35/200)
  assert.equal(scan.links[0].y,10/500)
})
