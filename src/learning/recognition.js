// Search for 7 × 7 alternating four-corner intersections. Piece centers
// scarcely affect this signal. The selection remains editable for scans,
// perspective errors and pages with several diagrams.
export function locate(gray, w, h) {
  const short = Math.min(w,h)
  let cached, intersections
  function score(x, y, size) {
    const d = Math.max(1, Math.round(size / 68))
    if (cached !== d) {
      cached = d
      intersections = new Int16Array(w*h)
      for (let i=d*w+d; i<w*h-d*w-d; i++) {
        const a = gray[i-d*w-d] + gray[i+d*w+d] - gray[i-d*w+d] - gray[i+d*w-d]
        intersections[i] = Math.max(-200, Math.min(200,a))
      }
    }
    let total = 0
    for (let row=1; row<8; row++) {
      const r = Math.round(y+size*row/8)*w
      for (let col=1; col<8; col++) {
        const i = r + Math.round(x+size*col/8)
        total += intersections[i] * ((row+col)%2 ? -1 : 1)
      }
    }
    return Math.abs(total)/98
  }
  let best = { quality: 0 }
  function consider(x, y, size) {
    if (x<0 || y<0 || x+size>w || y+size>h) return
    const quality = score(x,y,size)
    if (quality > best.quality) best = { x, y, size, quality }
  }
  for (let size=short; size>=short*.15; size*=.973) {
    const stride = Math.max(1, Math.round(size/56))
    for (let y=0; y<=h-size; y+=stride) {
      for (let x=0; x<=w-size; x+=stride) consider(x,y,size)
    }
  }
  if (best.quality < 14) return null
  for (const step of [Math.max(1,best.size/140), .5]) {
    const seed = best
    for (let r=-4; r<=4; r++) for (let i=-3; i<=3; i++) for (let j=-3; j<=3; j++)
      consider(seed.x+i*step,seed.y+j*step,seed.size+r*step)
  }
  return refine(gray, w, h, best)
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

// Input is a square crop, downsampled to 320 x 320 pixels.
export function decode(gray, classify) {
  const cells = []
  for (let tile=0; tile<64; tile++) {
    const ox = tile%8*40, oy = Math.floor(tile/8)*40
    const edge = [], input = new Float32Array(400)
    for (let y=0; y<20; y++) for (let x=0; x<20; x++) {
      const i = (oy+y*2)*320 + ox+x*2
      const value = (gray[i]+gray[i+1]+gray[i+320]+gray[i+321])/1020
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
