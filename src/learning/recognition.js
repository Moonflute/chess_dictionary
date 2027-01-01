import { correctedCells, startingArray } from './printStyle.js'
import { centerGlyphs, fitFrame, framedBoards, rectify, suppressDots } from './scanFrame.js'

// A light 3x3 blur suppresses the diagonal strokes of printed squares. Only
// filter the thumbnail, never the full resolution crop used to read pieces.
function smooth(source,w,h) {
  const out = new Uint8Array(source)
  for (let y=1; y<h-1; y++) for (let x=1; x<w-1; x++) {
    const i = y*w+x
    const sides = source[i-1]+source[i+1]+source[i-w]+source[i+w]
    const corners = source[i-w-1]+source[i-w+1]+source[i+w-1]+source[i+w+1]
    out[i] = (source[i]*9+sides*3+corners)/25
  }
  return out
}

// Use the seven alternating internal corners of each rank and file. Compute
// horizontal sums once per scale so a page with many diagrams needs one pass.
function grids(source, w, h, automatic) {
  const found = framedBoards(source,w,h)
  if (found.length && (!automatic || found.length>=12)) return found
  const gray = smooth(source,w,h)
  const short = Math.min(w,h)
  const peaks = new Map()
  const scales = new Map()
  const lines = new Int16Array(w*h)
  function intersections(size) {
    const d = Math.max(1, Math.round(size / 68))
    if (scales.has(d)) return scales.get(d)
    const corners = new Int16Array(w*h)
    for (let i=d*w+d; i<w*h-d*w-d; i++) {
      const a = gray[i-d*w-d] + gray[i+d*w+d] - gray[i-d*w+d] - gray[i+d*w-d]
      corners[i] = Math.max(-200, Math.min(200,a))
    }
    scales.set(d,corners)
    return corners
  }
  const threshold = automatic ? 17 : 14
  for (let size=short; size>=Math.max(24,short*.15); size*=.973) {
    const corners = intersections(size)
    const stride = Math.max(1,Math.round(size/56))
    const offsets = Array.from({ length:7 },(_,i) => Math.round(size*(i+1)/8))
    const [a,b,c,d,e,f,g] = offsets
    for (let y=a; y<h; y++) {
      for (let i=y*w,end=i+w-size; i<=end; i+=stride) {
        lines[i] = corners[i+a]-corners[i+b]+corners[i+c]-corners[i+d]+corners[i+e]-corners[i+f]+corners[i+g]
      }
    }
    const [u,v,z,j,k,l,m] = offsets.map(n => n*w)
    for (let y=0; y<=h-size; y+=stride) {
      for (let x=0; x<=w-size; x+=stride) {
        const i = y*w+x
        const quality = Math.abs(lines[i+u]-lines[i+v]+lines[i+z]-lines[i+j]+lines[i+k]-lines[i+l]+lines[i+m])/98
        if (quality < threshold) continue
        // Keep a local maximum per small neighborhood, not all overlapping hits.
        const key = Math.floor((y+size/2)/12)*w + Math.floor((x+size/2)/12)
        if (!peaks.has(key) || quality > peaks.get(key).quality) peaks.set(key,{ x,y,size,quality })
      }
    }
  }

  function score(x,y,size) {
    if (x < 0 || y < 0 || x+size > w || y+size > h) return 0
    const corners = intersections(size)
    let total = 0
    for (let row=1; row<8; row++) {
      const r = Math.round(y+size*row/8)*w
      for (let col=1; col<8; col++) {
        const i = r + Math.round(x+size*col/8)
        total += corners[i] * ((row+col)%2 ? -1 : 1)
      }
    }
    return Math.abs(total)/98
  }
  const overlaps = box => found.some(other => {
    const dx = Math.min(box.x+box.size,other.x+other.size)-Math.max(box.x,other.x)
    const dy = Math.min(box.y+box.size,other.y+(other.height || other.size))-Math.max(box.y,other.y)
    return dx>0 && dy>0 && dx*dy > .25*Math.min(box.size,other.size)**2
  })
  for (let best of [...peaks.values()].sort((a,b) => b.quality-a.quality)) {
    if (overlaps(best)) continue
    for (const step of [Math.max(1,best.size/140), .5]) {
      const seed = best
      for (let r=-4; r<=4; r++) for (let i=-3; i<=3; i++) for (let j=-3; j<=3; j++) {
        const x=seed.x+i*step, y=seed.y+j*step, size=seed.size+r*step
        const quality = score(x,y,size)
        if (quality > best.quality) best = { x,y,size,quality }
      }
    }
    const box = alignGrid(gray,w,h,refine(gray,w,h,best),automatic)
    if (!box || overlaps(box)) continue
    found.push(box)
    if (!automatic || found.length === 12) break
  }
  return found
}

// Periodic grid intersections can also match a board shifted by a rank or
// file, especially with hatched squares. Compare all 112 neighboring pairs.
function alignGrid(gray,w,h,seed,automatic) {
  let best = seed
  let score = checkerPattern(gray,w,seed)
  if (score >= 64 && score < 112) {
    const cell = seed.size/8
    for (const dx of [-1,0,1]) for (const dy of [-1,0,1]) {
      if (!dx && !dy) continue
      const box = { ...seed, x:seed.x+dx*cell, y:seed.y+dy*cell }
      if (box.x<0 || box.y<0 || box.x+box.size>w || box.y+box.size>h) continue
      const matches = checkerPattern(gray,w,box)
      if (matches > score) { best = box; score = matches }
    }
  }
  if (best !== seed) {
    best = refine(gray,w,h,best)
    score = checkerPattern(gray,w,best)
  }
  return automatic && score < 86 ? null : best
}

// Sample near each square's corners to avoid reading the piece as background.
function checkerPattern(gray, width, box) {
  const cell = box.size/8
  const levels = []
  let delta = 0
  for (let row=0;row<8;row++) for (let col=0;col<8;col++) {
    let sum = 0
    for (const y of [.12,.22,.78,.88]) {
      const offset = Math.floor(box.y+(row+y)*cell)*width
      for (const x of [.12,.22,.78,.88]) sum += gray[offset+Math.floor(box.x+(col+x)*cell)]
    }
    levels.push(sum/16)
    delta += (row+col)%2 ? -sum/16 : sum/16
  }
  if (Math.abs(delta)/32 < 16) return 0
  let matches = 0
  for (let i=0;i<64;i++) {
    const sign = Math.sign(delta) * ((i%8+(i>>3))%2 ? -1 : 1)
    if (i%8<7 && sign*(levels[i]-levels[i+1]) > 6) matches++
    if (i<56 && sign*(levels[i]-levels[i+8]) > 6) matches++
  }
  return matches
}

export function locate(gray,w,h) {
  return grids(gray,w,h,false)[0] || null
}

export function locateBoards(gray,w,h) {
  const boxes = grids(gray,w,h,true).sort((a,b) => a.y-b.y)
  const ordered = []
  while (boxes.length) {
    const first = boxes[0]
    const row = []
    while (boxes.length && boxes[0].y-first.y <= Math.min(first.size,boxes[0].size)*.35) row.push(boxes.shift())
    ordered.push(...row.sort((a,b) => a.x-b.x))
  }
  return ordered
}

// Fit the seven internal grid lines to sub-pixel precision. Searching for
// alternating signed edges avoids accidentally snapping to the piece outlines.
export function refine(gray, w, h, seed) {
  const cell = seed.size / 8
  function fit(origin, start, dx, dy) {
    let center = 0, step = 0, strength = 0
    for (let line=1; line<8; line++) {
      const estimate = origin + line*cell
      let best = 0, at = estimate
      for (let x=Math.round(estimate-cell*.27); x<=estimate+cell*.27; x++) {
        let score = 0
        for (let j=0; j<8; j++) for (const f of [.09,.17,.82,.91]) {
          const i = x*dx + Math.floor(start+(j+f)*cell)*dy
          const d = Math.max(1,Math.floor(cell*.035))
          score += (gray[i+(d-1)*dx] - gray[i-d*dx]) * (j%2 ? -1 : 1)
        }
        const rank = Math.abs(score) - Math.abs(estimate-x)*5
        if (rank>best) { best=rank; at=x }
      }
      center += at/7
      strength += best/224
      step += (line-4)*at/28
    }
    return { center, step, strength }
  }
  const a=fit(seed.x,seed.y,1,w), b=fit(seed.y,seed.x,w,1)
  const size=4*(a.step+b.step)
  if (Math.min(a.strength,b.strength)<12 || Math.abs(size-seed.size)>cell*.6) return seed
  return { x: Math.max(0,Math.min(w-size,a.center-size/2)),
    y: Math.max(0,Math.min(h-size,b.center-size/2)), size, quality: seed.quality }
}

export function grayscale(image) {
  const pixels = image.data
  const gray = new Uint8Array(pixels.length/4)
  for (let i=0; i<gray.length; i++) gray[i] = (pixels[i*4]*3 + pixels[i*4+1]*6 + pixels[i*4+2])/10
  return gray
}

export function readDiagram(gray, width, height, region) {
  const frame = fitFrame(gray,width,height,region)
  const box = frame || refine(gray,width,height,region)
  const tiles = rectify(gray,width,height,box)
  if (frame?.unshaded) return { box, tiles:centerGlyphs(tiles) }
  if (frame) suppressDots(tiles)
  return { box, tiles }
}

// Quantized dense classifier trained on synthetic glyphs only. The model
// layout and label order are defined in scripts/train-pieces.py.
export function classifier(buffer) {
  const data = new Int8Array(buffer)
  const model = new DataView(buffer)
  return function classify(input) {
    let offset = 0
    for (const width of [96,48,13]) {
      const factor = model.getFloat32(offset,true)
      offset += 4
      const next = new Float32Array(width)
      for (let i=0; i<=input.length; i++) {
        const n = i===input.length ? 1 : input[i]
        for (let j=0; j<width; j++) next[j] += n*data[offset++]
      }
      input = next.map(v => factor * (width===13 ? v : Math.max(0,v)))
    }
    const peak = Math.max(...input)
    const score = 1 / input.reduce((sum,n) => sum + Math.exp(n-peak),0)
    return { symbol: '.KQRBNPkqrbnp'[input.indexOf(peak)], score }
  }
}

// On empty hatched squares, ink varies across the lines but is nearly
// constant along them. A piece interrupts that pattern in both directions.
function plainHatching(gray, ox, oy) {
  let left = 0, right = 0
  for (let y=6; y<34; y++) for (let x=6; x<34; x++) {
    const i = (oy+y)*320 + ox+x
    left += Math.abs(gray[i-319] - gray[i+319])
    right += Math.abs(gray[i-321] - gray[i+321])
  }
  return Math.max(left,right) > 28*28*18 && Math.min(left,right) < 28*28*4
}

// Input is a square crop, downsampled to 320 x 320 pixels.
export function decode(gray, classify, mode = 'original') {
  const cells = []
  const scale = mode === 'large' ? 1.12 : mode === 'small' ? .86 : 1
  const shift = mode === 'left' ? -2 : mode === 'right' ? 2 : 0
  for (let tile=0; tile<64; tile++) {
    const ox = tile%8*40, oy = Math.floor(tile/8)*40
    if (plainHatching(gray,ox,oy)) {
      cells.push({ symbol:'.', score:1 })
      continue
    }
    const edge = [], input = new Float32Array(400)
    for (let y=0; y<20; y++) for (let x=0; x<20; x++) {
      const px = Math.round(19+(x*2-19)*scale) + shift
      const py = Math.round(19+(y*2-19)*scale)
      const i = (oy+Math.max(0,Math.min(38,py)))*320 + ox+Math.max(0,Math.min(38,px))
      let value = (gray[i]+gray[i+1]+gray[i+320]+gray[i+321])/1020
      if (mode === 'contrast') value = Math.min(1,Math.max(0,(value-.22)*1.7))
      input[y*20+x] = value
      if ((x<4 || x>=16) && (y<4 || y>=16)) edge.push(value)
    }
    const bg = edge.sort((a,b)=>a-b)[35]
    const features = input.map((n,i) => {
      const x = i%20, y = Math.floor(i/20)
      return x===0 || y===0 || x===19 || y===19 ? 0 : (bg-n)/Math.max(bg,.43)
    })
    cells.push(classify(features))
  }
  return cells
}

// A workbook needs a playable position. In the reader this is just a hint:
// an instructional illustration can have any number of pieces.
function plausibility(cells) {
  let penalty = 0
  for (const side of ['KQRBNP','kqrbnp']) {
    const counts = [...side].map(symbol => cells.filter(c => c.symbol === symbol).length)
    const [kings,queens,rooks,bishops,knights,pawns] = counts
    const extra = Math.max(0,queens-1) + [rooks,bishops,knights].reduce((n,v) => n+Math.max(0,v-2),0)
    const surplus = Math.max(0,counts.reduce((a,b) => a+b)-16,pawns+extra-8)
    if (surplus > 2) return Infinity
    penalty += 4*surplus
    penalty += Math.abs(kings-1)*4
  }
  return penalty + cells.filter((c,i) => (i<8 || i>=56) && c.symbol.toLowerCase()==='p').length*3
}

// A PDF chess font supplies its own cell values. Correct only a previously
// reported mix-up supported by the actual print, preserving all other codes.
export function fontCells(gray, position, samples) {
  const symbols = position.replaceAll('/','').replace(/[1-8]/g,n=>'.'.repeat(Number(n)))
  const cells = Array.from(symbols,symbol=>({symbol,score:1}))
  const corrected = correctedCells(gray,cells,samples,true)
  const penalty = plausibility(corrected)
  return Number.isFinite(penalty) && penalty<=plausibility(cells) ? corrected : cells
}

export function scanCandidates(gray, classify, samples = [], { allowDiagram = false } = {}) {
  const variants = ['original','contrast','small','large'].map(mode => decode(gray,classify,mode))
  const weights = [2, 1.25, 1, 1]
  // Some print fonts are systematically off-center in the square.
  if (plausibility(variants[0]) || variants[0].some(c => c.score < .75)) {
    variants.push(decode(gray,classify,'left'), decode(gray,classify,'right'))
    weights.push(1,1)
  }
  const votes = variants[0].map((_,i) => {
    const scores = new Map()
    variants.forEach((board,n) => {
      const { symbol, score } = board[i]
      scores.set(symbol,(scores.get(symbol) || 0) + weights[n]*score)
    })
    return scores
  })
  const best = votes.map((scores,i) => {
    const [symbol] = [...scores].sort((a,b) => b[1]-a[1])[0]
    const matches = variants.map(v => v[i]).filter(c => c.symbol === symbol)
    return matches.reduce((a,b) => a.score > b.score ? a : b)
  })
  const unique = new Map()
  for (const board of [best,...variants]) {
    const key = board.map(c => c.symbol).join('')
    const penalty = plausibility(board)
    if (unique.has(key) || (!allowDiagram && !Number.isFinite(penalty))) continue
    const rank = board.reduce((sum,c,i) => sum+votes[i].get(c.symbol),0) - (allowDiagram ? 0 : penalty*5)
    const cells = board.map((c,i) => votes[i].size > 1 ? { ...c, score:Math.min(c.score,.8) } : c)
    unique.set(key,{ cells, rank, invalid: penalty > 0 })
  }
  const ranked = [...unique.values()].sort((a,b) =>
    (!allowDiagram && Number(a.invalid)-Number(b.invalid)) || b.rank-a.rank)
  if (samples.length) {
    const initial = ranked[0]?.cells || best
    const cells = correctedCells(gray,initial,samples)
    const learned = cells.filter(c=>c.learned).length
    const penalty = plausibility(cells)
    if (learned && (allowDiagram || (Number.isFinite(penalty) && penalty<=plausibility(initial)))) {
      // Keep the original candidate available even when all votes favored it.
      const key = cells.map(c=>c.symbol).join('')
      const old=ranked.indexOf(unique.get(key))
      if (old>=0) ranked.splice(old,1)
      ranked.unshift({ cells, learned, invalid:penalty>0 })
    }
  }
  if (!ranked.length || ranked[0].invalid) {
    const cells=startingArray(gray,ranked[0]?.cells || best)
    // In the reader keep the visual result first, even if it has no kings.
    if (cells) ranked.splice(allowDiagram ? 1 : 0,0,{ cells, opening:true })
  }
  return ranked.slice(0,3)
}

export function piecesFrom(cells, reverse) {
  const pieces = {}, unsure = []
  cells.forEach(({ symbol, score }, i) => {
    const index = reverse ? 63-i : i
    const sq = 'abcdefgh'[index%8] + (8-Math.floor(index/8))
    if (symbol !== '.') pieces[sq] = symbol
    if (score < .85) unsure.push(sq)
  })
  return { pieces, unsure }
}
