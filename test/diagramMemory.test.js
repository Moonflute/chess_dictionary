import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SQUARES } from 'chess.js'
import { bookSamples, matchingBoard, pageRegions, rememberDiagram, savedBoards } from '../src/reader/diagramMemory.js'
import { boardAt, lineOf, moveBoard, pageChange, patchFields, replayBoard, setupFen, startingBoard } from '../src/reader/study.js'
import { startingPoints } from '../src/reader/notation.js'
import { readRecord } from '../src/reader/sync.js'
import { scanCandidates } from '../src/learning/recognition.js'
import { correctedCells, descriptor } from '../src/learning/printStyle.js'

const fresh = { schema:1,id:'1'.repeat(64),name:'Example',fields:{},fileId:'book',count:2 }
const box = { x:.1,y:.2,size:.3,height:.2 }
const pieces = { e8:'k',e1:'K',c3:'N' }
const fen = setupFen(pieces,'b','')
const cells = SQUARES.map(s=>({ symbol:s==='c3' ? 'B' : pieces[s] || '.', score:.99 }))
const tile = SQUARES.indexOf('c3')
function page(index, offset=0) {
  const gray = new Uint8Array(320*320).fill(245)
  for (let y=9; y<34; y++) for (let x=12; x<27; x++) {
    if (x>21 && y<16) continue
    gray[(Math.floor(index/8)*40+y)*320+index%8*40+x+offset] = 30
  }
  return gray
}

// White ink on shaded squares produces both positive and negative samples.
function printed(pawn, bishop, dx=0, dy=0, bg=165) {
  const gray = new Uint8Array(320*320).fill(bg)
  for (const tile of [pawn,bishop]) {
    const offset = Math.floor(tile/8)*40*320 + (tile%8)*40
    for (let y=1; y<36; y++) for (let x=6; x<34; x++) {
      const w = Math.abs(x-20)
      const head = tile===pawn ? 6-Math.hypot(w,y-14) : 8-w-Math.abs(y-11)*.78
      const body = y>=19 ? (y>29 ? 11 : (y-19)*.4+4)-w : -1
      const ink = Math.max(head,body)
      if (ink>=0) gray[offset+(y+dy)*320+x+dx] = ink<2 || y>=34 ? 12 : 251
    }
  }
  return gray
}

test('signed print corrections survive sync and distinguish pawns and bishops on new squares',()=>{
  const p = SQUARES.indexOf('c3'), b = SQUARES.indexOf('e2')
  const image = printed(p,b)
  const position = setupFen({ ...pieces,c3:'P',e2:'B' },'b','')
  const wrong = (p,b) => cells.map((c,i)=>({ symbol:i===p ? 'B' : i===b ? 'P' :
    SQUARES[i]==='e8' ? 'k' : SQUARES[i]==='e1' ? 'K' : '.', score:.99 }))
  const patch = rememberDiagram(fresh,1,box,position,'white',image,wrong(p,b))
  const restored = readRecord(JSON.parse(JSON.stringify(patchFields(fresh,patch))),fresh.id)
  const samples = bookSamples(restored)
  assert.equal(samples.length,2)
  for (const s of samples) {
    assert.equal(s.from,s.symbol==='P' ? 'B' : 'P')
    const raw = descriptor(image,s.tile)
    assert.ok(raw.some(n=>n<0) && raw.some(n=>n>0))
    assert.deepEqual(Int8Array.from(atob(s.shape),c=>c.charCodeAt(0)),raw)
  }
  const a = SQUARES.indexOf('a4'), d = SQUARES.indexOf('d5')
  for (const next of [printed(a,d),printed(a,d,2,-1,175),printed(a,d,2,-1,195)]) {
    let i=0
    const draft = wrong(a,d)
    const [learned, original] = scanCandidates(next,()=>draft[i++%64],samples)
    assert.equal(learned.learned,2)
    assert.equal(learned.cells[a].symbol,'P')
    assert.equal(learned.cells[a].was,'B')
    assert.equal(learned.cells[d].symbol,'B')
    assert.equal(learned.cells[d].was,'P')
    assert.equal(original.cells[a].symbol,'B')
    assert.equal(original.cells[d].symbol,'P')
    assert.deepEqual(correctedCells(next,draft,bookSamples(fresh)),draft)
  }
  // A prior correction is not a general instruction to swap every P/B.
  const draft = wrong(a,d)
  const legacy = samples.map(({ symbol,shape,tile })=>({ symbol,shape,tile }))
  assert.equal(correctedCells(printed(a,d),draft,legacy)[a].symbol,'P')
  assert.deepEqual(correctedCells(printed(a,d,2,-1,195),draft,legacy),draft)
  assert.deepEqual(correctedCells(printed(d,a),draft,samples),draft)
  assert.deepEqual(correctedCells(printed(a,d,2,-1,245),draft,samples),draft)
})

test('confirming a new reading removes obsolete labels without teaching other candidates',()=>{
  const original = patchFields(fresh,rememberDiagram(fresh,1,box,fen,'white',page(tile),cells))
  const duplicate = patchFields(original,rememberDiagram(original,2,box,fen,'white',page(tile),cells))
  assert.equal(bookSamples(duplicate).length,1)
  const bishop = setupFen({ ...pieces,c3:'B' },'b','')
  const updated = patchFields(original,rememberDiagram(original,1,box,bishop,'white',page(tile),cells))
  assert.equal(bookSamples(updated).length,0)
  assert.equal(savedBoards(updated,1)[0].fen,bishop)
})

test('a confirmed diagram remembers only corrections and ranks a matching glyph on a later page',()=>{
  const changes = rememberDiagram(fresh,1,box,fen,'white',page(tile),cells)
  const book = patchFields(fresh,changes)
  const samples = bookSamples(book)
  assert.equal(samples.length,1)
  assert.equal(samples[0].tile,tile)
  assert.equal(samples[0].symbol,'N')
  const other = SQUARES.indexOf('f5')
  const next = cells.map((c,i)=>i===tile ? { symbol:'.',score:1 } : i===other ? cells[tile] : c)
  let i=0
  const classify = ()=>next[i++%64]
  const result = scanCandidates(page(other,1),classify,samples)
  assert.equal(result[0].learned,1)
  assert.equal(result[0].cells[other].symbol,'N')
  assert.equal(result[1].cells[other].symbol,'B')
  assert.ok(result[0].cells[other].score<.85)
  assert.equal(scanCandidates(page(other),classify,bookSamples(fresh))[0].cells[other].symbol,'B')
  assert.deepEqual(correctedCells(page(other),next,[...samples,{ ...samples[0],symbol:'Q' }]),next)
  assert.deepEqual(correctedCells(new Uint8Array(320*320).fill(255),next,samples),next)
})

test('matching by page region survives different render sizes and a second board on the same page',()=>{
  const left = { ...box }
  const right = { ...box,x:.56 }
  const reversed = [...cells].reverse()
  let book = patchFields(fresh,rememberDiagram(fresh,1,right,fen,'black',page(63-tile),reversed))
  book = patchFields(book,rememberDiagram(book,1,left,fen,'white',page(tile),cells))
  const restored = readRecord(book,book.id)
  const saved = savedBoards(restored,1)
  assert.equal(saved.length,2)
  assert.equal(savedBoards(restored,2).length,0)
  const after = matchingBoard(saved,{ ...right,x:.563,y:.201,size:.299 })
  assert.equal(after.orientation,'black')
  assert.equal(after.fen,fen)
  assert.equal(after.samples[0].tile,63-tile)
  assert.equal(pageRegions(saved,[right,left,{ ...left,y:.72 }]).length,3)
  const update = rememberDiagram(restored,1,{ ...right,x:.562 },fen,'black',page(63-tile),reversed)
  assert.deepEqual(Object.keys(update),[after.key])
  const removed = patchFields(restored,{ [after.key]:null })
  assert.equal(savedBoards(readRecord({ ...removed,schema:1 },book.id),1).length,1)
})

test('confirming a suggested starting array teaches only the inferred shapes in that book',()=>{
  const confirmed=cells.map((cell,i)=>i===tile ? { symbol:'N',score:.65,inferred:true } : cell)
  const book=patchFields(fresh,rememberDiagram(fresh,1,box,fen,'white',page(tile),confirmed))
  assert.deepEqual(bookSamples(book).map(s=>[s.tile,s.symbol]),[[tile,'N']])
  assert.deepEqual(bookSamples(fresh),[])
})

test('a non-playing diagram round-trips with notes, marks, a base and prior legal branches',()=>{
  const fen = setupFen({e4:'P',e5:'p'},'b','')
  const initial = moveBoard(startingBoard,{ type:'play',san:'e4' })
  const diagram = moveBoard(initial,{ type:'edit',fen })
  assert.equal(diagram.diagram,true)
  assert.equal(moveBoard(diagram,{ type:'play',san:'d5' }),diagram)
  const saved = moveBoard({...diagram,orientation:'black',shapes:[{fen,move:'e4e5',color:'#ee647c'}]},{type:'save'})
  const data = patchFields(fresh,{
    ...rememberDiagram(fresh,1,box,fen,'black',page(tile),[]),
    'board:1':saved, ['note:1:'+fen]:{text:'pawn structure',line:lineOf(saved)},
  })
  const restored = readRecord(JSON.parse(JSON.stringify(patchFields(data,pageChange(data,2)))),fresh.id)
  assert.deepEqual(boardAt(restored,2),saved)
  assert.deepEqual(restored.fields['note:1:'+fen].value.line,lineOf(saved))
  const boards = savedBoards(restored,1)
  assert.equal(boards[0].diagram,true)
  assert.equal(boards[0].fen,fen)
  assert.equal(boards[0].orientation,'black')
  assert.deepEqual(startingPoints(saved,boards).map(p=>p.fen),[startingBoard.fen])
  const back = moveBoard(saved,{type:'branch',line:saved.branches[0]})
  assert.ok(!back.diagram)
  assert.equal(replayBoard(back).fen(),replayBoard(initial).fen())
  assert.equal(moveBoard(back,{type:'return'}).diagram,true)
  assert.equal(moveBoard(back,{type:'note',line:lineOf(saved)}).diagram,true)
  const fixed = moveBoard(saved,{type:'edit',fen:startingBoard.fen})
  assert.ok(!fixed.diagram)
  assert.equal(replayBoard(fixed).fen(),startingBoard.fen)
})

test('diagram mode only admits an 8x8 placement and never a game, quiz or malformed record',()=>{
  const line = {...startingBoard,diagram:true,fen:setupFen({},'w','')}
  for (const fen of ['8/8/8/8/8/8/8 w - - 0 1','8/8/8/8/8/8/8/7X w - - 0 1',
    '8/8/8/8/8/8/8/8 x - - 0 1',line.fen+' other',null]) {
    const bad = patchFields(fresh,{'board:1':{...line,fen},'diagram:1:a':{...box,...line,fen,samples:[]}})
    assert.deepEqual(readRecord(bad,fresh.id).fields,{})
  }
  const trial = {...line,moves:['e4'],cursor:1}
  const bad = patchFields(fresh,{'board:1':trial,'quiz:2:x':{...trial,prompt:'move'}})
  assert.deepEqual(readRecord(bad,fresh.id).fields,{})
})

test('bad Drive records cannot supply out-of-page crops, invalid samples or untagged impossible positions',()=>{
  const [value] = Object.values(rememberDiagram(fresh,1,box,fen,'white',page(tile),cells))
  for (const patch of [{ x:1 },{ height:-1 },{ orientation:'any' },{ fen:'8/8/8/8/8/8/8/8 w - - 0 1' },
    { samples:[{ tile:1,shape:'bad',symbol:'N' }] }, { samples:[{ ...value.samples[0],from:'wrong' }] },
    { samples:Array(65).fill(value.samples[0]) }]) {
    const invalid = patchFields(fresh,{ 'diagram:1:bad':{ ...value,...patch },'diagram:3:test':value })
    assert.deepEqual(readRecord(invalid,fresh.id).fields,{})
  }
})
