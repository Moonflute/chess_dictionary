// PDF text coordinates use a top-left origin, in points at scale 1.
// Do not normalize the Merida font as whitespace: three pieces use control
// codes for tab/newline. They survive in PDF.js's original text operators.
const skak = '0ZKJQLRSBANMPOkjqlrsbanmpo'
const symbols = '..KKQQRRBBNNPPkkqqrrbbnnpp'
const merida = { 3:'.', 5:'.', 94:'r' }
for (const [i, s] of [...'PpNnBbRrQqKkPpNnBbRQqKk'].entries()) merida[i+8] = s

function placement(cells) {
  if (cells.length !== 64 || cells.some(c => !c)) return ''
  return cells.join('').match(/.{8}/g).join('/').replace(/\.+/g, dots => dots.length)
}

export function meridaBoards(text) {
  return text.split('!!!!!!!!"').slice(1).map(part => {
    const ranks = part.split("%@ABCDEFG")[0].matchAll(/[8-?]([^$]{1,8})\$/g)
    const cells = []
    for (const [,rank] of ranks) {
      // PDF.js can omit the blank light-square glyph. Every other glyph
      // encodes its own square color, so restore only the missing light cells.
      const start = cells.length
      for (const c of rank) {
        const code = c.charCodeAt(0)
        const dark = code === 5 || code >= 20
        if (dark && (cells.length + start/8) % 2 === 0) cells.push('.')
        cells.push(merida[code])
      }
      if (cells.length === start+7) cells.push('.')
      if (cells.length !== start+8) return ''
    }
    return placement(cells)
  })
}

const skakRanks = runs => runs.filter(t => t.s.length === 8 && [...t.s].every(c => skak.includes(c)))

export function skakBoards(runs) {
  const rows = skakRanks(runs)
  const result = []
  for (let i = 0; i+7 < rows.length; i+=8) {
    const ranks = rows.slice(i,i+8)
    result.push(placement([...ranks.map(r => r.s).join('')].map(c => symbols[skak.indexOf(c)])))
  }
  return result
}

const inside = (a, t) => a.x-2 <= t.x && a.x+a.w+2 >= t.x && a.y-2 <= t.y && a.y+a.h+2 >= t.y
const label = (runs, a) => runs.find(t => inside(a,t) && /^\d{1,6}$/.test(t.s))?.s

export function diagrams(page) {
  const { links, runs, width, height, raw } = page
  const wood = raw && meridaBoards(raw)
  const boards = wood || skakBoards(runs)
  if (boards.length) {
    const boxes = links.filter(a => wood ? a.h > height*.2 : a.w < width*.18 && label(runs,a))
    const ranks = !wood && skakRanks(runs)
    return boards.map((position,i) => {
      const a = boxes[i]
      const sign = wood && a && runs.find(t => inside(a,t) && /^[TU]$/.test(t.s))
      // Font diagrams have no image rectangle. A point inside the printed
      // board lets us choose the correct detection even on a multi-board page.
      const mark = wood ? a : ranks[i*8+4]
      const anchor = mark && { x:mark.x+mark.w/2, y:wood ? mark.y+mark.h/2 : mark.y }
      return { position, kind: wood ? 'merida' : 'skak', to: a?.to,
        anchor,
        turn: sign ? sign.s === 'T' ? 'b' : 'w' : '', number: a && Number(label(runs.filter(t => !wood || t.x-a.x < a.w*.12 && t.h<14),a)) }
    })
  }
  // Some scanned exercise books link each number, arranged in three
  // columns. Keep an anchor even when a faint or marked board fails OCR.
  const boxes = links.filter(a => a.w/width > .065 && a.w/width < .072 && a.h/height > .017 && a.h/height < .023)
  if (boxes.length >= 3 &&
      boxes.every((a,i) => !((i+1)%3) || i+1===boxes.length || Math.abs(boxes[i+1].y-a.y)<8 && boxes[i+1].x-a.x > width*.25)) {
    return boxes.map(a => ({ to: a.to, kind: 'scan', box: { x:a.x+width*.011, y:a.y+a.h, size:width*.22 } }))
  }
  return []
}

export function printedBox(anchor, boxes) {
  if (!anchor) return
  const matches = boxes.filter(b => anchor.x>=b.x && anchor.x<b.x+b.size &&
    anchor.y>=b.y && anchor.y<b.y+(b.height || b.size))
  if (matches.length===1) return matches[0]
}

// Some fonts don't draw alternating squares. A full-board link (Merida)
// or eight aligned ranks (Skak) can still frame the illustration for a
// person. These bounds include margins and must not train the recognizer.
export function fontPreview(page,kind,index) {
  if (kind==='merida') {
    const a = page.links.filter(a=>a.h>page.height*.2)[index]
    if (a && a.w/a.h>.7 && a.w/a.h<1.4) return { x:a.x,y:a.y,size:a.w,height:a.h }
  } else if (kind==='skak') {
    const ranks = skakRanks(page.runs).slice(index*8,index*8+8)
    if (ranks.length!==8) return
    const { x,y,w } = ranks[0]
    const step = (ranks[7].y-y)/7
    if (step>0 && Math.abs(w/step-8)<1 && ranks.every((r,i)=>
      Math.abs(r.x-x)<step*.1 && Math.abs(r.w-w)<step*.1 && Math.abs(r.y-y-i*step)<step*.1)) {
      return { x,y:y-step,size:w,height:step*8.25 }
    }
  }
}

// The slot is local to the question page. Book numbers and answer clips
// aren't coordinates, even when the two pages have the same layout.
export function sourceBox({ width,height }, row, boxes) {
  const box = row.box || boxes[row.slot-1]
  if (!box) return
  const { x,y,size,height:h=size } = box
  if (x>=0 && y>=0 && size>0 && h>0 && x+size<=width+1 && y+h<=height+1) return box
}

export function previewRegion({ width,height }, box) {
  if (!box) return { x:0,y:0,width,height,whole:true }
  // Leave room for the frame and small offsets in scans near the page edge.
  const pad = box.size*.035
  const x = Math.max(0,box.x-pad), y = Math.max(0,box.y-pad)
  return { x,y, width:Math.min(width,box.x+box.size+pad)-x,
    height:Math.min(height,box.y+(box.height || box.size)+pad)-y, whole:false }
}

const figurines = { '¢':'K', '£':'Q', '¦':'R', '¥':'B', '¤':'N', '\u0085':'N', '†':'+', '‡':'#' }
function join(runs) {
  let text = '', last
  for (const t of runs) {
    if (last && (t.y-last.y > t.h*.45 || t.x-last.x-last.w > t.h*.13)) text+=' '
    text += t.s
    last = t
  }
  return text.replace(/[¢£¦¥¤†‡\u0085]/g, c => figurines[c]).replaceAll('X','x').replace(/([1-8QRBNO])m/g,'$1#')
    .replace(/\s+/g,' ').trim()
}

// Match by reciprocal PDF links, then by the order of individual anchors
// within the same page pair. Printed page numbers can differ from PDF pages.
export function collectAnswers(page, byRef, previous) {
  const answers = page.links.filter(a => byRef.get(a.to)?.some(r => r.to === page.ref))
  // A game can flow into the next column or page before a new number.
  function continuation(row, left, end) {
    if (row?.kind !== 'skak' || !row.excerpt) return
    const more = page.runs.filter(t => t.y > page.height*.075 && t.y < end &&
      (t.x < page.width*.5) === left && !/[가-힣]/.test(t.s))
    if (more.length) row.excerpt = (row.excerpt + ' ' + join(more)).slice(0,1200)
  }
  for (const [i,a] of answers.entries()) {
    const row = byRef.get(a.to).find(r => r.to === page.ref && !r.answerPage)
    if (!row) continue
    const wood = row.kind === 'merida', scan = row.kind === 'scan'
    const left = wood || a.x < page.width*.5
    if (!i && previous?.answerPage === page.n-1) continuation(previous,true,a.y)
    if (i && !left && answers[i-1].x < page.width*.5) continuation(previous,false,a.y)
    previous = row
    const next = answers[i+1]
    const end = next && (wood || (next.x < page.width*.5) === left) ? next.y : page.height*.968
    const runs = page.runs.filter(t => t.y >= a.y && t.y < end &&
      (wood || (t.x < page.width*.5) === left) && (wood || !/[가-힣]/.test(t.s)))
      .sort((t,u) => Math.abs(t.y-u.y) < 3 ? t.x-u.x : t.y-u.y)
    const first = runs[0]?.s.match(/^(\d{1,6})\b/)?.[1]
    if (!scan && first && row.number && Number(first) !== row.number) {
      row.issue = '해답 번호 확인'
    }
    // The Merida edition has a one-line game heading. The other layouts
    // put the answer on the same baseline as the linked number.
    const body = wood ? runs.filter(t => t.y > a.y+a.h) : runs
    const text = join(body)
    if (wood) {
      const primary = body.find(t => /^\d+\./.test(t.s))
      if (primary) row.line = join(body.filter((t,i) => t.font === primary.font ||
        (figurines[t.s] && body[i+1]?.font === primary.font)))
    }
    if (scan) {
      const right = left ? page.width*.5 : page.width*.94
      row.answerBox = { x:a.x-3, y:a.y-1, w:right-a.x+3, h:Math.min(135,end-a.y) }
    }
    row.answerPage = page.n
    row.excerpt = (wood ? text : text.replace(scan ? /^[\d ]+\s*[-–]\s*/ : /^\d+\s*/, '')).slice(0,1200)
  }
  return previous
}

export function categorize(page, chapter) {
  const header = page.runs.filter(t => t.y < page.height*.09).map(t => t.s).join(' ')
  const mate = header.match(/(?:Mate in |#|([1-4])\s*수\s*메이트)([1-4])?/i)
  const level = chapter.match(/(초급|중급|고급)/)?.[1]
  let topic = level ? '전술' : chapter || '전술'
  if (mate && (mate[1] || mate[2])) topic = (mate[1] || mate[2])+'수 메이트'
  else if (/White draws/.test(header)) topic='무승부'
  else if (/White wins/.test(header)) topic='승리'
  else if (/Games - Diagrams/.test(header)) topic='미니어처 게임'
  return { level: level || '미분류', topic: topic.slice(0,100) }
}
