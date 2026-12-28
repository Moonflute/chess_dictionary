import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_POSITION } from 'chess.js'
import { followPage, keepPreview, moveChoices, moveText, pageContext, parseNotation, playable,
  previewAt, startingPoints, turnPreview } from '../src/reader/notation.js'
import { moveBoard, replayBoard, startingBoard } from '../src/reader/study.js'
import { pageNotation, ocrNotation } from '../src/reader/pageText.js'

const endgame = '5B2/8/8/6K1/8/8/p1k5/8 b - - 0 1'
const opening = parseNotation('1.d4 d5 2.h3')
const comments = parseNotation('2...e5!? 해설 3.e4? 다음 3...Bg4? 4.dxe5? 다른 수는 4.Bg5 또는 4.Qxg4')
const check = parseNotation('4...Bb4+? 체크를 막는 수는 5.c3, 5.Nc3, 5.Nd2, 5.Bd2, 5.Qd2')
const start = { ...previewAt(startingPoints(startingBoard,[])[0],opening,0), page:1 }

test('page turns keep the printed main line and offer each reply from the same check',()=>{
  const second = followPage(turnPreview({ ...start,running:true },2),comments)
  assert.deepEqual(keepPreview(second).moves,['d4','d5','h3','e5','e4','Bg4','dxe5'])
  const alt = { ...second,index:2,step:4 }
  assert.equal(replayBoard(keepPreview(alt)).get('g4').type,'q')
  const third = followPage(turnPreview(alt,3),check)
  const before = replayBoard(keepPreview(third))
  assert.ok(before.inCheck())
  assert.equal(before.get('g4').type,'b')
  assert.equal(before.get('e5').color,'w')
  const choices = moveChoices(third.lines,third.index,third.step)
  assert.deepEqual(choices.map(c=>c.san),['c3','Nc3','Nd2','Bd2','Qd2'])
  for (const choice of choices) {
    const kept = keepPreview({ ...third,...choice })
    assert.deepEqual(kept.moves,['d4','d5','h3','e5','e4','Bg4','dxe5','Bb4+',choice.san])
    assert.equal(replayBoard(kept).inCheck(),false)
    assert.deepEqual(moveChoices(third.lines,choice.index,choice.step),choices)
  }
  const back=turnPreview(third,2)
  assert.deepEqual(keepPreview(back),keepPreview(alt))
  assert.equal(back.running,false)
  assert.equal(startingBoard.moves.length,0)
})

test('direct access rebuilds the printed moves from consecutive pages, never arbitrary legal jumps',()=>{
  const book={ fields:{} }
  const cache=[{ page:2,lines:comments }]
  assert.deepEqual(pageContext(null,cache,3,check),{ missing:1 })
  assert.deepEqual(pageContext(book,cache,3,check),{ missing:1 })
  cache.push({ page:1,lines:opening })
  assert.deepEqual(pageContext(null,cache,3,check),{})
  const { point }=pageContext(book,cache,3,check)
  const preview=previewAt(point,check,check.at(-1).tokens[1].id)
  assert.equal(replayBoard(keepPreview(preview)).get('d2').type,'q')
  assert.equal(point.line.moves.at(-1),'dxe5')
  assert.deepEqual(pageContext(book,cache,3,parseNotation('5...Bb4+')), {})
  assert.deepEqual(pageContext(book,cache,2,parseNotation('1.e4')), {})
})

test('nonconsecutive or illegal moves stop the preview, prose-only pages pause and preserve it',()=>{
  const next=turnPreview(start,2)
  assert.equal(turnPreview(start,3),null)
  for (const invalid of ['1.e4','2...Qh4','3...e5','2...e5+','2.Nc3']) {
    assert.equal(followPage(next,parseNotation(invalid)),null,invalid)
  }
  for (const result of ['1-0','0–1','½-½','1/2 - 1/2']) {
    const ended=parseNotation('1.d4 d5 2.h3 '+result)
    const preview=previewAt(start.point,ended,0)
    assert.equal(followPage(turnPreview({ ...preview,page:1 },2),comments),null)
  }
  const paused=followPage(next,[])
  assert.equal(paused.carried,true)
  const resumed=followPage(turnPreview(paused,3),comments)
  assert.equal(replayBoard(keepPreview(resumed)).get('e5').color,'b')
  const alternatives=followPage(turnPreview(resumed,4),parseNotation('4...Bb4+ 또는 4...Nc6'))
  assert.equal(alternatives.step,0)
  assert.deepEqual(moveChoices(alternatives.lines,0,0).map(c=>c.san),['Bb4+','Nc6'])
})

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
