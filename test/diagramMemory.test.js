import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SQUARES } from 'chess.js'
import { bookSamples, matchingBoard, pageRegions, rememberDiagram, savedBoards } from '../src/reader/diagramMemory.js'
import { patchFields, setupFen } from '../src/reader/study.js'
import { readRecord } from '../src/reader/sync.js'
import { scanCandidates } from '../src/learning/recognition.js'
import { correctedCells } from '../src/learning/printStyle.js'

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

test('bad Drive records cannot supply out-of-page crops, invalid samples or impossible positions',()=>{
  const [value] = Object.values(rememberDiagram(fresh,1,box,fen,'white',page(tile),cells))
  for (const patch of [{ x:1 },{ height:-1 },{ orientation:'any' },{ fen:'8/8/8/8/8/8/8/8 w - - 0 1' },
    { samples:[{ tile:1,shape:'bad',symbol:'N' }] }, { samples:Array(65).fill(value.samples[0]) }]) {
    const invalid = patchFields(fresh,{ 'diagram:1:bad':{ ...value,...patch },'diagram:3:test':value })
    assert.deepEqual(readRecord(invalid,fresh.id).fields,{})
  }
})
