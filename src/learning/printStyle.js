// A compact, background-relative descriptor of one 40px cell. Pooling keeps
// the outline of the glyph while suppressing the print screen and grid edges.
export function descriptor(gray, tile, dx=0, dy=0) {
  const offset = Math.floor(tile/8)*40*320 + (tile%8)*40
  const bins = new Float32Array(100)
  const edges = []
  for (let y=0; y<40; y++) {
    const row = offset + Math.max(0,Math.min(39,y+dy))*320
    for (let x=0; x<40; x++) {
      bins[Math.floor(y/4)*10+Math.floor(x/4)] += gray[row+Math.max(0,Math.min(39,x+dx))]/16
    }
  }
  for (const y of [0,1,8,9]) for (const x of [0,1,8,9]) edges.push(bins[y*10+x])
  const bg = edges.sort((a,b)=>a-b)[8]
  const shape = new Int8Array(100)
  for (let i=0; i<100; i++) {
    const k = i%10===0 || i%10===9 || i<10 || i>=90 ? .35 : 1
    shape[i] = Math.round(k*(bg-bins[i])*.49)
  }
  return shape
}

export function encodeShape(gray, tile) {
  const shape = descriptor(gray,tile)
  // A glyph can be brighter than the paper. Serialize its signed contrast
  // as raw bytes, so btoa receives only 0..255 and old records still decode.
  return btoa(String.fromCharCode(...new Uint8Array(shape.buffer)))
}

function distance(a,b) {
  let a2=0, b2=0, dot=0
  for (let i=0; i<a.length; i++) {
    a2 += a[i]*a[i]
    b2 += b[i]*b[i]
    dot += a[i]*b[i]
  }
  // Flat squares must never acquire a piece from a correction elsewhere.
  if (Math.min(a2,b2) < 2600) return Infinity
  return (a2+b2-2*dot)/(a2+b2)
}

// Only propose the initial array when the ink supports it. An opening with
// even one pawn moved, or a different back rank, must not be filled in.
export function startingArray(gray,cells) {
  const normal='rnbqkbnrpppppppp'+'.'.repeat(32)+'PPPPPPPPRNBQKBNR'
  if (cells.some((c,i)=>(c.symbol==='.')!==(normal[i]==='.'))) return null
  const expected=[normal,[...normal].reverse().join('')].find(target=>{
    let back=0, pawns=0
    cells.forEach(({symbol},i)=>{
      if (symbol==='.' || symbol!==target[i]) return
      if (symbol.toLowerCase()==='p') pawns++
      else back++
    })
    return back>=9 && pawns>=10 && back+pawns>=22
  })
  if (!expected) return null
  const shapes=cells.map((_,i)=>descriptor(gray,i))
  for (const row of [0,56]) {
    // The three matching pairs, the queen/king order and the two pawn rows
    // provide independent evidence even for an unfamiliar typeface.
    const sameKind=i=>cells[i].symbol.toLowerCase()===expected[i].toLowerCase()
    if (!sameKind(row+3) && !sameKind(row+4)) return null
    for (let k=0;k<3;k++) if (distance(shapes[row+k],shapes[row+7-k])>.15) return null
    const start=row===0 ? 8 : 48
    const pawns=shapes.slice(start,start+8)
    if (!pawns.some(p=>pawns.every(q=>distance(p,q)<.16))) return null
  }
  return cells.map((cell,i)=>cell.symbol===expected[i] ? cell : { symbol:expected[i],score:.65,inferred:true })
}

export function correctedCells(gray, cells, samples, requireReported = false) {
  if (!samples.length) return cells
  const patterns = samples.map(({ symbol, from, shape }) =>
    ({ symbol, from, values:Int8Array.from(atob(shape),c=>c.charCodeAt(0)) }))
  return cells.map((cell,tile) => {
    if (requireReported && !patterns.some(p=>p.from===cell.symbol)) return cell
    const query = descriptor(gray,tile)
    if (query.reduce((sum,value)=>sum+value*value,0) < 2600) return cell
    const scores = new Map()
    // Grid alignment can vary slightly even on consecutive pages. Compare
    // within this square only and prefer an equally good unshifted match.
    for (let dy=-2; dy<=2; dy++) for (let dx=-2; dx<=2; dx++) {
      const shifted = dx || dy ? descriptor(gray,tile,dx,dy) : query
      for (const { symbol, from, values } of patterns) {
        const error = distance(shifted,values) + (Math.abs(dx)+Math.abs(dy))*.002
        if (error < (scores.get(symbol)?.error ?? 1)) scores.set(symbol,{ symbol,from,error })
      }
    }
    const [first, second] = [...scores.values()].sort((a,b)=>a.error-b.error)
    if (!first || first.symbol === cell.symbol || (requireReported && first.from!==cell.symbol)) return cell
    // A font can provoke the same high-confidence mistake throughout a
    // book. Allow more scan noise only for that exact labeled confusion.
    const repeated = cell.symbol!=='.' && first.symbol!=='.' && first.from===cell.symbol
    const limit = repeated ? .16 : cell.score>.9 ? .045 : .095
    if (first.error > limit || (second && second.error-first.error < Math.max(.025,first.error*.5))) return cell
    return { symbol:first.symbol, score:.8, learned:true, was:cell.symbol }
  })
}
