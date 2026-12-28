import { parseNotation } from './notation.js'

// Join split font runs without losing their coordinates. Reading order comes
// from the PDF text layer (or the OCR engine for image-only pages).
export function pageNotation(runs, origin = 'pdf') {
  let text = '', last
  const spans = []
  for (const run of runs) {
    const { str,x,y,h } = run
    if (!str || !(h>0) || text.length>60000) continue
    if (last) {
      const gap = x-last.x-last.w
      if (last.endLine || Math.abs(y-last.y)>.55*Math.max(h,last.h) || gap < -h) text += '\n'
      else if (gap>h*.12 && !/\s$/.test(text) && !/^\s/.test(str)) text += ' '
    }
    spans.push({ ...run, start:text.length, end:text.length+str.length })
    text += str
    last = run
  }

  const lines = parseNotation(text)
  const unique = new Map()
  for (const line of lines) for (const t of line.tokens) unique.set(t.id,t)
  const links = []
  let first = 0
  for (const t of [...unique.values()].sort((a,b)=>a.id-b.id)) {
    while (first<spans.length && spans[first].end<=t.moveStart) first++
    for (let i=first; i<spans.length && spans[i].start<t.end; i++) {
      const r = spans[i]
      if (r.w<=0 || r.vertical || !r.str.trim()) continue
      const fraction = pos => {
        if (pos<=r.start) return 0
        if (pos>=r.end) return 1
        return r.fraction ? r.fraction(pos-r.start) : (pos-r.start)/r.str.length
      }
      const left = fraction(t.moveStart), right = fraction(t.end)
      links.push({ id:t.id, san:t.san, x:r.x+left*r.w, y:r.y, w:(right-left)*r.w, h:r.h })
    }
  }
  return { lines, links, origin, text }
}

export async function readTextPage(doc,number) {
  const page = await doc.getPage(number)
  const { items, styles } = await page.getTextContent()
  const view = page.getViewport({ scale:1 })
  const ctx = document.createElement('canvas').getContext('2d')
  const runs = []
  for (const { str, transform, fontName, width, hasEOL } of items) {
    if (!str) continue
    const [a,b,c,d,tx,ty] = transform
    const [x,y] = view.convertToViewportPoint(tx,ty)
    const [right,baseline] = view.convertToViewportPoint(tx+a,ty+b)
    const font = styles[fontName]
    const h = Math.hypot(c,d)/view.height
    runs.push({ str, x:x/view.width, y:y/view.height-(font?.ascent || .84)*h,
      w:width/view.width, h:h*((font?.ascent || .84)+.16), endLine:hasEOL, vertical:right<=x || Math.abs(baseline-y)>.1*Math.abs(right-x),
      fraction:n=>{
        ctx.font = '100px '+(font?.fontFamily || 'serif')
        return ctx.measureText(str.slice(0,n)).width/(ctx.measureText(str).width || 1)
      } })
  }
  return pageNotation(runs)
}

export function ocrNotation(blocks,width,height) {
  const runs = []
  for (const block of blocks) for (const par of block.paragraphs) for (const line of par.lines) {
    for (const { text,bbox:{ x0,x1,y0,y1 } } of line.words) {
      runs.push({ str:text, x:x0/width, y:y0/height, w:(x1-x0)/width, h:(y1-y0)/height })
    }
    if (runs.length) runs.at(-1).endLine = true
  }
  return pageNotation(runs,'ocr')
}
