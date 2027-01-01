// Printed boards often have a continuous ink frame even when the checker
// pattern is very faint. Work on a page thumbnail, then refit the four sides
// independently on the full resolution page only when the reader opens a board.
const clamp = (x,max) => Math.max(0,Math.min(max,x))

function pixel(gray,w,h,x,y) {
  x = clamp(x-.5,w-1)
  y = clamp(y-.5,h-1)
  const i = Math.floor(y)*w+Math.floor(x)
  const dx = x%1, dy = y%1
  const j = i + (x<w-1 ? 1 : 0), k = y<h-1 ? w : 0
  return (gray[i]*(1-dx)+gray[j]*dx)*(1-dy) + (gray[i+k]*(1-dx)+gray[j+k]*dx)*dy
}

// Trace a near-horizontal line (or a near-vertical one with the axes swapped).
// A solid line has support across its length. Dots and glyphs leave gaps.
function edge(gray,w,h,vertical,along,span,across,direction,loose) {
  const stride = vertical ? 1 : w
  const step = vertical ? w : 1
  const limit = vertical ? w : h
  const samples = 48
  const radius = Math.floor(span*.0025)
  const slopes = Math.min(26,Math.ceil(span*.065))
  const center = along+span/2
  const low = loose ? -.14 : -.05, high = loose ? .24 : .1
  let best = 0, line
  for (let s=-slopes; s<=slopes; s++) {
    const slope = .115*s/slopes
    const shift = new Int32Array(samples)
    let margin=0
    for (let i=0; i<samples; i++) {
      const x = Math.floor(center+span*((i+.5)/samples-.5)*.72)
      const offset = Math.round(slope*(x+.5-center))
      margin = Math.max(margin,Math.abs(offset))
      shift[i] = x*step+offset*stride
    }
    for (let d=Math.floor(low*span); d<=high*span; d++) {
      const pos = Math.round(across-.5)+direction*d
      // Do not wrap samples near a page edge onto the next scanline.
      if (pos<margin || pos>=limit-margin) continue
      const spread = Math.min(radius,pos-margin,limit-1-pos-margin)*stride
      const start = pos*stride
      let ink = 0, hits = 0
      for (let i=0; i<samples; i++) {
        const index = start+shift[i]
        let value = gray[index]
        if (spread) value = (2*value+gray[index-spread]+gray[index+spread])/4
        ink += 255-value
        if (value < 223) hits++
      }
      const score = ink/samples - Math.abs(d)/span*65
      if (score > best && hits >= samples*.79) {
        line = { slope, intercept:pos+.5-slope*center }
        best = score
      }
    }
  }
  if (!line || best < 45) return null
  // Locate the center of the stroke at subpixel precision. Regress against
  // the stroke centers to remove the angle quantization of the search above.
  const band = Math.max(1,Math.round(span*.009))
  let count=0, sum=0, sumX=0, sumXX=0, sumXY=0
  for (let i=0; i<samples; i++) {
    const x = Math.floor(center+span*((i+.5)/samples-.5)*.8)
    const pos = Math.floor(line.intercept+line.slope*(x+.5))
    let mass=0, weighted=0
    for (let y=Math.max(0,pos-band); y<=Math.min(limit-1,pos+band); y++) {
      const weight = Math.max(0,215-gray[x*step+y*stride])**2
      mass += weight
      weighted += weight*(y+.5)
    }
    if (!mass) continue
    const dx=x+.5-center, y=weighted/mass
    count++
    sum+=y
    sumX+=dx
    sumXX+=dx*dx
    sumXY+=dx*y
  }
  if (count<samples*.6) return null
  const slope = (count*sumXY-sumX*sum)/(count*sumXX-sumX*sumX)
  return { slope, intercept: (sum-slope*sumX)/count-slope*center }
}

function cross(horizontal,vertical) {
  const x = (vertical.intercept+vertical.slope*horizontal.intercept)/(1-horizontal.slope*vertical.slope)
  return { x,y:horizontal.intercept+horizontal.slope*x }
}

// Validate the actual 8x8 pattern. Paper margins, text boxes and tables can
// have four good edges too. Sample the corners of cells away from the ink.
function pattern(gray,w,h,[a,b,c,d]) {
  let contrast=0
  const levels = new Float32Array(64)
  for (let i=0; i<64; i++) {
    let total=0
    for (const dy of [.12,.2,.8,.88]) {
      const v=((i>>3)+dy)/8
      const x0=a.x+(d.x-a.x)*v, x1=b.x+(c.x-b.x)*v
      const y0=a.y+(d.y-a.y)*v, y1=b.y+(c.y-b.y)*v
      for (const dx of [.12,.2,.8,.88]) {
        const u=(i%8+dx)/8
        total += Math.max(65,pixel(gray,w,h,x0+(x1-x0)*u,y0+(y1-y0)*u))
      }
    }
    levels[i]=total/16
    contrast += (i%8+(i>>3))%2 ? -levels[i] : levels[i]
  }
  if (Math.abs(contrast)/32 < 8) return 0
  let matches=0
  for (let i=0; i<64; i++) {
    const sign=Math.sign(contrast)*((i%8+(i>>3))%2 ? -1 : 1)
    if (i%8<7 && (levels[i]-levels[i+1])*sign>3) matches++
    if (i<56 && (levels[i]-levels[i+8])*sign>3) matches++
  }
  return matches
}

// A photocopy can lose every trace of the dark squares. Measure the last
// continuous stroke of each side (there may be two), then check the ink
// against an 8x8 lattice. Merely finding a square frame is not sufficient.
function unshadedGrid(gray,w,h,corners) {
  const [a,b,c,d]=corners
  function point(u,v) {
    const x=a.x+(b.x-a.x)*u, y=a.y+(b.y-a.y)*u
    return { x:x+(d.x+(c.x-d.x)*u-x)*v, y:y+(d.y+(c.y-d.y)*u-y)*v }
  }
  function sample(u,v) {
    const { x,y }=point(u,v)
    return pixel(gray,w,h,x,y)
  }
  function inset(side,span) {
    let last=0
    const step=1/Math.max(128,span)
    for (let offset=0;offset<.027;offset+=step) {
      const depth=side>=2 ? 1-offset : offset
      let hits=0
      for (let k=0;k<40;k++) {
        const x=.1+(k+.5)/50
        if ((side%2 ? sample(x,depth) : sample(depth,x))<195) hits++
      }
      if (hits>=33) last=offset
    }
    return last+step/2
  }
  const left=inset(0,b.x-a.x), top=inset(1,d.y-a.y)
  const width=1-left-inset(2,b.x-a.x), height=1-top-inset(3,d.y-a.y)
  // Page thumbnails blend fine ink with white paper. On a full-size scan
  // discard the paler remnants of the grid before measuring the gutters.
  const span=Math.min(b.x-a.x,d.y-a.y)
  const cutoff=span<128 ? 220 : span<224 ? 210 : 185
  const ink=(x,y)=>Math.max(0,cutoff-sample(left+x*width/8,top+y*height/8))/cutoff
  let occupied=0, total=0, across=0, down=0
  // Finer sampling keeps a thin outline (e.g. one white pawn) from
  // disappearing between sample points on the full-size page.
  const samples=span<128 ? 12 : 24
  for (let row=0;row<8;row++) for (let col=0;col<8;col++) {
    let mass=0
    for (let j=0;j<samples;j++) {
      const y=row+(j+.5)/samples
      for (let i=0;i<samples;i++) mass+=ink(col+(i+.5)/samples,y)
      if (col) down+=ink(col,y)
      if (row) across+=ink(col+(j+.5)/samples,row)
    }
    total+=mass
    if (mass>samples*samples*.03) occupied++
  }
  // Empty boxes, solid illustrations, tables and ordinary text lack either
  // well separated glyphs or clear gutters in both directions.
  const mean=total/(64*samples*samples)
  const gutter=Math.max(across,down)/(56*samples)
  // A lesson may show just one piece, or an entire rank of pawns.
  if (!occupied || total<occupied*samples*samples*.04 || gutter>mean*.42) return null
  return [point(left,top),point(left+width,top),point(left+width,top+height),point(left,top+height)]
}

export function fitFrame(gray,w,h,{ x,y,size,height=size },loose = true) {
  const left=edge(gray,w,h,true,y,height,x,1,loose)
  if (!left) return null
  const right=edge(gray,w,h,true,y,height,x+size,-1,loose)
  if (!right || Math.abs(left.slope-right.slope)>.1) return null
  const top=edge(gray,w,h,false,x,size,y,1,loose)
  if (!top) return null
  const bottom=edge(gray,w,h,false,x,size,y+height,-1,loose)
  if (!bottom || Math.abs(top.slope-bottom.slope)>.1) return null
  const corners=[cross(top,left),cross(top,right),cross(bottom,right),cross(bottom,left)]
  const xs=corners.map(p=>p.x), ys=corners.map(p=>p.y)
  const x0=clamp(Math.min(...xs),w), y0=clamp(Math.min(...ys),h)
  const width=clamp(Math.max(...xs),w)-x0, tall=clamp(Math.max(...ys),h)-y0
  if (width<.68*size || tall<.68*height || width/tall<.8 || width/tall>1.25) return null
  const quality=pattern(gray,w,h,corners)
  const box={ x:x0,y:y0,size:width,height:tall,corners,quality }
  if (quality>=76) return box
  const grid=unshadedGrid(gray,w,h,corners)
  return grid ? { ...box, corners:grid, unshaded:true } : null
}

// Connected ink on the thumbnail gives a bounded set of inexpensive seeds.
// A second threshold picks up very thin rules after page downsampling.
export function framedBoards(gray,w,h) {
  const minimum=Math.max(24,Math.min(w,h)*.15)
  const queue = new Int32Array(w*h)
  const found=[]
  for (const cutoff of [185,230]) {
    const seen=new Uint8Array(w*h)
    for (let i=0; i<gray.length; i++) {
      if (seen[i] || gray[i]>=cutoff) continue
      queue[0]=i
      seen[i]=1
      let count=1, left=w, right=0, top=h, bottom=0
      for (let n=0; n<count; n++) {
        const j=queue[n], x=j%w, y=Math.floor(j/w)
        left=Math.min(left,x)
        right=Math.max(right,x)
        top=Math.min(top,y)
        bottom=Math.max(bottom,y)
        for (let a=Math.max(0,y-1); a<=Math.min(h-1,y+1); a++) {
          for (let b=Math.max(0,x-1); b<=Math.min(w-1,x+1); b++) {
            const k=a*w+b
            if (!seen[k] && gray[k]<cutoff) { seen[k]=1; queue[count++]=k }
          }
        }
      }
      const size=right-left+1, height=bottom-top+1
      if (Math.min(size,height)<minimum || size/height<.78 || size/height>1.28 || count<size*2.5) continue
      if (found.some(f=>Math.abs(f.x-left)<size*.1 && Math.abs(f.y-top)<height*.1)) continue
      const box=fitFrame(gray,w,h,{ x:left,y:top,size,height },false)
      if (box) found.push(box)
      if (found.length>=12) return found
    }
  }
  return found
}

// Bilinear mapping of the four corners handles rotation, skew and uneven
// scan scaling. Supersample when shrinking so halftone dots average out.
export function rectify(gray,w,h,box) {
  const { x,y,size,height=size }=box
  const [a,b,c,d]=box.corners || [{ x,y },{ x:x+size,y },{ x:x+size,y:y+height },{ x,y:y+height }]
  const out=new Uint8Array(320*320)
  const scale=Math.min(3,Math.ceil(Math.max(size,height)/320))
  const side=320*scale
  const line=new Float32Array(320)
  for (let j=0; j<side; j++) {
    const v=(j+.5)/side
    const x0=a.x+(d.x-a.x)*v, x1=b.x+(c.x-b.x)*v
    const y0=a.y+(d.y-a.y)*v, y1=b.y+(c.y-b.y)*v
    for (let i=0; i<side; i++) {
      const u=(i+.5)/side
      line[Math.floor(i/scale)] += pixel(gray,w,h,x0+(x1-x0)*u,y0+(y1-y0)*u)
    }
    if ((j+1)%scale===0) {
      const offset=320*Math.floor(j/scale)
      for (let i=0; i<320; i++) out[offset+i]=Math.round(line[i]/(scale*scale))
      line.fill(0)
    }
  }
  return out
}

// With no screen or hatching to confuse with the glyph, use its actual
// bounds. Typeset pawns often sit far below the center of their squares.
export function centerGlyphs(tiles) {
  const out=new Uint8Array(tiles.length).fill(255)
  for (let tile=0;tile<64;tile++) {
    const start=(tile>>3)*40*320+(tile%8)*40
    let top=40, left=40, right=0, bottom=0, count=0
    for (let y=2;y<38;y++) for (let x=2;x<38;x++) {
      const i=start+y*320+x
      if (tiles[i]>=165 || (tiles[i-1]>=165 && tiles[i+1]>=165) ||
          (tiles[i-320]>=165 && tiles[i+320]>=165)) continue
      top=Math.min(y,top)
      bottom=Math.max(y,bottom)
      left=Math.min(x,left)
      right=Math.max(x,right)
      count++
    }
    if (count<24 || bottom-top<7 || right-left<6) continue
    const dx=Math.round((left+right-39)/2), dy=Math.round((top+bottom-39)/2)
    for (let y=2;y<38;y++) {
      if (y-dy<0 || y-dy>=40) continue
      const from=Math.max(2,dx), to=Math.min(38,40+dx)
      out.set(tiles.subarray(start+y*320+from,start+y*320+to),start+(y-dy)*320+from-dx)
    }
  }
  return out
}

// Halftone dots are dark at pixel scale but fade when averaged in 4x4
// blocks. Keep structured shadows, fine outlines and strong strokes.
export function suppressDots(tiles) {
  for (let tile=0; tile<64; tile++) {
    const start=(tile>>3)*40*320+(tile%8)*40
    let total=0, squares=0, energy=0, darkest=255
    for (let y=4; y<36; y+=4) for (let x=4; x<36; x+=4) {
      let sum=0
      for (let j=0; j<4; j++) {
        const i=start+(y+j)*320+x
        for (let k=i; k<i+4; k++) {
          sum+=tiles[k]
          energy+=tiles[k]*tiles[k]
        }
      }
      const level=sum/16
      total+=level
      squares+=level*level
      darkest=Math.min(darkest,level)
    }
    const mean=total/64
    const variance=squares/64-mean*mean
    const pixelVariance=energy/1024-mean*mean
    if (mean<150 || mean-darkest>80 || variance>21**2 || 4*variance>pixelVariance) continue
    for (let y=start; y<start+40*320; y+=320) tiles.fill(Math.round(mean),y,y+40)
  }
}
