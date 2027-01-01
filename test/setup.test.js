import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultPieces } from 'react-chessboard'
import { Resvg } from '@resvg/resvg-js'
import { SQUARES } from 'chess.js'
import { classifier, grayscale, locateBoards, piecesFrom, readDiagram, scanCandidates } from '../src/learning/recognition.js'
import { fitFrame, suppressDots } from '../src/learning/scanFrame.js'
import { checkSetup, placement, placePiece, setupFen, setupPieces, moveBoard, replayBoard, startingBoard } from '../src/reader/study.js'

test('blank drafts, drag, king relocation, erasure and black to play', () => {
  const empty = setupFen({}, 'w', '')
  assert.deepEqual(setupPieces(empty), {})
  assert.throws(() => checkSetup(empty))
  let pieces = placePiece({},'b1','K')
  pieces = placePiece(pieces,'g5','K')
  pieces = placePiece(pieces,'c2','k')
  pieces = placePiece(pieces,'a7','p')
  pieces = placePiece(pieces,'a2','p','a7')
  assert.deepEqual(pieces,{ g5:'K', c2:'k', a2:'p' })
  assert.deepEqual(placePiece(pieces,'a2',''),{ g5:'K', c2:'k' })
  const fen = checkSetup(setupFen(pieces,'b',''))
  const game = replayBoard(moveBoard(startingBoard,{ type:'edit', fen }))
  assert.equal(game.turn(),'b')
  assert.equal(game.move('a1=Q').promotion,'q')
})

test('editing an incomplete scan preserves duplicates until corrected, impossible material cannot be applied', () => {
  const double = setupPieces('4k3/8/8/8/8/8/8/3KK3 w - - 0 1')
  assert.deepEqual(double,{ e8:'k', d1:'K', e1:'K' })
  assert.deepEqual(placePiece(double,'a1','K'),{ e8:'k',a1:'K' })
  assert.throws(() => checkSetup('4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1'), /승격/)
  assert.equal(checkSetup('4k3/8/8/8/8/8/PPPPPPP1/QQ2K3 w - - 0 1').split(' ')[1],'w')
})

const model = classifier(Uint8Array.from(readFileSync('src/learning/pieces.bin')).buffer)
function printed(pieces, spacing, slope) {
  const gray = new Uint8Array(320*320).fill(250)
  SQUARES.forEach((square,i) => {
    const x = i%8, y = i>>3
    const symbol = pieces[square]
    let pixels
    if (symbol) {
      const piece = defaultPieces[(symbol === symbol.toUpperCase() ? 'w' : 'b') + symbol.toUpperCase()]
      const svg = renderToStaticMarkup(createElement(piece)).replaceAll('100%', '36')
      pixels = new Resvg(svg,{ font:{ loadSystemFonts:false } }).render().pixels
    }
    for (let dy=0;dy<40;dy++) for (let dx=0;dx<40;dx++) {
      const offset = (40*y+dy)*320 + x*40+dx
      if (spacing && (x+y)%2 && (dx+slope*dy+80*spacing)%spacing<2) gray[offset]=15
      if (!pixels || dx<2 || dy<2 || dx>=38 || dy>=38) continue
      const p = 4*((dy-2)*36+dx-2)
      gray[offset] = Math.min(255, Math.round(pixels[p] + gray[offset]*(1-pixels[p+3]/255)))
    }
  })
  return gray
}

test('book diagrams preserve the printed pieces even when there is no possible game',()=>{
  for (const pieces of [{}, {e4:'N'}, {a1:'k',h8:'P'}, {e8:'k',a1:'K',h1:'K'},
    {e1:'K',e2:'k'}, {a2:'K',b7:'k',b2:'R'}, Object.fromEntries(SQUARES.map(s=>[s,'Q']))]) {
    const fen = setupFen(pieces,'w','')
    assert.throws(()=>checkSetup(fen))
    assert.deepEqual(placement(fen),{fen,diagram:true})
    let n=0
    const [top]=scanCandidates(printed(pieces),()=>({ symbol:pieces[SQUARES[n++%64]] || '.',score:.98 }),[],{allowDiagram:true})
    assert.deepEqual(piecesFrom(top.cells,false).pieces,pieces)
  }
  assert.deepEqual(placePiece({e1:'K',a1:'K'},'c4','K','a1',true),{e1:'K',c4:'K'})
  assert.deepEqual(placement(startingBoard.fen),{fen:startingBoard.fen})
})

test('a weak guess of kings cannot override the visual consensus in a reader diagram',()=>{
  let n=0
  const classify=()=>{
    const i=n++%64, weak=n>192 && n<=256
    return {symbol:i===35 ? 'B' : weak && i===1 ? 'k' : weak && i===61 ? 'K' : '.',score:weak ? .76 : .99}
  }
  const [top,alternative]=scanCandidates(printed({d4:'B'}),classify,[],{allowDiagram:true})
  assert.deepEqual(piecesFrom(top.cells,false).pieces,{d4:'B'})
  assert.deepEqual(piecesFrom(alternative.cells,false).pieces,{d4:'B',b8:'k',f1:'K'})
})

test('striped dark squares stay empty and real pieces on them survive both hatch directions', () => {
  const pieces = { b8:'k', d4:'P', f7:'r', a1:'K' }
  for (const [spacing,slope] of [[6,1],[9,-1]]) {
    const results = scanCandidates(printed(pieces,spacing,slope),model)
    assert.deepEqual(piecesFrom(results[0].cells,false).pieces,pieces)
    assert.deepEqual(piecesFrom(results[0].cells,true).pieces,{ g1:'k', e5:'P', c2:'r', h8:'K' })
  }
})

test('candidate boards are unique, capped at three and mark conflicting cells for correction', () => {
  const gray = grayscale({ data:new Uint8Array(320*320*4).fill(255) })
  let n = 0
  const choices = scanCandidates(gray,() => {
    const i = n++ % 64
    const variant = Math.floor((n-1)/64)
    const symbol = i===0 ? 'k' : i===63 ? 'K' : i===10 ? 'pbnr'[variant] : '.'
    return { symbol,score: .98 }
  })
  assert.equal(choices.length,3)
  assert.equal(new Set(choices.map(r => r.cells[10].symbol)).size,3)
  assert.equal(choices[0].cells[10].symbol,'p')
  assert.ok(choices.every(r => piecesFrom(r.cells,false).unsure.includes('c7')))
  assert.deepEqual(scanCandidates(gray,() => ({ symbol:'Q', score:.99 })),[])
  assert.equal(scanCandidates(gray,model).length,1)
})

// A synthetic scan with a page rule, uneven margins, a compressed vertical
// axis, and a stippled background. No PDF or book images are needed.
function scannedPage(pieces, skew, tilt, unshaded=false) {
  const glyphs = printed(pieces)
  const w = 500, h = 540
  const page = new Uint8Array(w*h).fill(254)
  let seed = 417
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    if (y===29) page[y*w+x]=10
    const u = (x-32-skew*(y-78))/(1-skew*tilt)/400
    const v = (y-78-tilt*(x-32))/(1-skew*tilt)/378
    const d = Math.min(u,v,1-u,1-v)
    if (unshaded && d<0 && d>=-.021 && (d>=-.011 || d<-.016)) page[y*w+x]=10
    if (d<0 || Math.max(u,v)>=1) continue
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const i = Math.floor(320*u), j = Math.floor(320*v)
    const dark = (Math.floor(i/40)+Math.floor(j/40))%2
    const ink = glyphs[j*320+i]
    if (unshaded) page[y*w+x]=dark && j%40===0 ? 195 : ink
    else page[y*w+x] = d<.0075 ? 14 : dark && ink===250 && seed/2**32<.18 ? 38 : ink
  }
  return { page,w,h }
}

test('washed-out squares inside double rules support automatic detection and loose manual cropping',()=>{
  const initial=setupPieces(startingBoard.fen)
  const advanced=placePiece(initial,'e4','P','e2')
  const middle=setupPieces('rn2k2r/pppbqpb1/4p1pp/4P3/8/2NB1N2/PPP2PPP/R2Q1RK1 w - - 0 1')
  for (const pieces of [initial,advanced,middle]) {
    const { page,w,h }=scannedPage(pieces,.022,-.016,true)
    const mini=new Float32Array(w*h/16)
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) mini[(y>>2)*w/4+(x>>2)]+=page[y*w+x]/16
    const boxes=locateBoards(Uint8Array.from(mini),w/4,h/4)
    assert.equal(boxes.length,1)
    const [{ x,y,size,height }]=boxes
    for (const region of [{ x:x*4,y:y*4,size:size*4,height:height*4 },{ x:5,y:37,size:468 }]) {
      const { box,tiles }=readDiagram(page,w,h,region)
      assert.ok(box.unshaded)
      const [first]=scanCandidates(tiles,model)
      assert.deepEqual(piecesFrom(first.cells,false).pieces,pieces)
    }
  }
})

test('a starting-position suggestion needs the matching glyphs, color and occupancy, in either orientation',()=>{
  const pieces=setupPieces(startingBoard.fen)
  for (const reverse of [false,true]) {
    const source=[...SQUARES]
    if (reverse) source.reverse()
    const visible=Object.fromEntries(SQUARES.map((s,i)=>[s,pieces[source[i]]]))
    const gray=printed(visible)
    let n=0
    const classify=()=>{
      const symbol=pieces[source[n++%64]] || '.'
      return { symbol:({ k:'q',N:'B',Q:'q' })[symbol] || symbol,score:.99 }
    }
    const [opening]=scanCandidates(gray,classify)
    assert.ok(opening.opening)
    assert.deepEqual(piecesFrom(opening.cells,reverse).pieces,pieces)
    assert.ok(piecesFrom(opening.cells,reverse).unsure.includes('e8'))
    const moved=placePiece(visible,'e4',visible.e2,'e2')
    assert.ok(!scanCandidates(printed(moved),classify)[0]?.opening)
    assert.ok(!scanCandidates(new Uint8Array(320*320).fill(254),classify)[0]?.opening)
  }
})

test('a sparse unshaded instructional diagram can have a single piece and no kings',()=>{
  for (const pieces of [{c3:'N'}, {a2:'P',c2:'P',f2:'P'}]) {
    const {page,w,h}=scannedPage(pieces,.01,-.01,true)
    const mini=new Float32Array(w*h/16)
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) mini[(y>>2)*w/4+(x>>2)]+=page[y*w+x]/16
    const hits=locateBoards(Uint8Array.from(mini),w/4,h/4)
    assert.equal(hits.length,1)
    const { x,y,size,height }=hits[0]
    const { tiles }=readDiagram(page,w,h,{ x:x*4,y:y*4,size:size*4,height:height*4 })
    const [first]=scanCandidates(tiles,model,[],{allowDiagram:true})
    assert.deepEqual(piecesFrom(first.cells,false).pieces,pieces)
  }
})

test('a page thumbnail still detects a single outlined knight after downsampling',()=>{
  const {page,w,h}=scannedPage({c3:'N'},.01,-.01,true)
  // Average over 2.5x2.5 source pixels, like a board about 160 px across
  // when the reader checks the whole page before opening a high-res crop.
  const width=w*2/5, height=h*2/5
  const mini=new Uint8Array(width*height)
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    let sum=0
    for (let j=0;j<5;j++) for (let i=0;i<5;i++) sum+=page[Math.floor((y*5+j)/2)*w+Math.floor((x*5+i)/2)]
    mini[y*width+x]=Math.round(sum/25)
  }
  assert.equal(locateBoards(mini,width,height).length,1)
})

test('a ruled table or text block inside a dark frame does not pass the glyph spacing check',()=>{
  for (const table of [true,false]) {
    const page=new Uint8Array(160*160).fill(255)
    for (let y=0;y<=128;y++) for (let x=0;x<=128;x++) {
      const ink=table ? y%16===0 || x%16===0 : y%11<7 && x%7<4 && x*y%5<4
      if (ink || Math.min(x,y,128-x,128-y)<2) page[(y+12)*160+x+9]=20
    }
    assert.deepEqual(locateBoards(page,160,160),[])
  }
})

test('find and rectify a tilted halftone board, including an oversized manual selection', () => {
  const pieces=setupPieces('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4')
  const { page,w,h }=scannedPage(pieces,.037,-.025)
  const mini=new Float32Array(w*h/16)
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const i=(y>>2)*w/4+(x>>2)
    mini[i]+=page[y*w+x]/16
  }
  const found=locateBoards(Uint8Array.from(mini),w/4,h/4)
  assert.equal(found.length,1)
  const hit=found[0]
  assert.ok(Math.abs(hit.x*4-32)<5 && Math.abs(hit.y*4-68)<5)
  const auto={ x:hit.x*4,y:hit.y*4,size:hit.size*4,height:hit.height*4 }
  for (const seed of [auto,{ x:13,y:18,size:480 }]) {
    const { box,tiles }=readDiagram(page,w,h,seed)
    assert.ok(Math.abs(box.corners[0].x-33)<2 && Math.abs(box.corners[0].y-79)<2)
    assert.ok(Math.abs(box.corners[2].x-445)<2 && Math.abs(box.corners[2].y-445)<2)
    const [first]=scanCandidates(tiles,model)
    assert.deepEqual(piecesFrom(first.cells,false).pieces,pieces)
  }
})

test('a plain rectangular border is not a diagram and fine continuous marks survive dot removal', () => {
  const page=new Uint8Array(120*120).fill(251)
  for (let y=10; y<=110; y++) for (let x=10; x<=110; x++) {
    if (x===10 || x===110 || y===10 || y===110) page[y*120+x]=12
  }
  assert.equal(fitFrame(page,120,120,{ x:10,y:10,size:100 }),null)
  assert.deepEqual(locateBoards(page,120,120),[])
  const tiles = new Uint8Array(320*320).fill(250)
  for (let y=7; y<32; y++) for (let x=17; x<=21; x++) tiles[y*320+x]=208
  const before=tiles.slice()
  suppressDots(tiles)
  assert.deepEqual(tiles,before)
})
