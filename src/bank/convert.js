import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { loadPdf, paint } from '../reader/pdf.js'
import { bookSamples } from '../reader/diagramMemory.js'
import { grayscale } from '../learning/recognition.js'
import { categorize, collectAnswers, diagrams } from './extract.js'
import { retryPlan } from './management.js'

function operators(list) {
  let raw = ''
  for (let i=0; i<list.fnArray.length; i++) {
    if (list.fnArray[i] !== OPS.showText) continue
    for (const glyph of list.argsArray[i][0]) raw += glyph.unicode || ''
  }
  return raw
}

async function readPage(page) {
  const view = page.getViewport({ scale:1 })
  const [{ items }, annotations] = await Promise.all([page.getTextContent({ disableNormalization:true }), page.getAnnotations()])
  const runs = items.filter(t => t.str?.trim()).map(t => {
    const [x,y] = view.convertToViewportPoint(...t.transform.slice(4))
    return { x,y, w:t.width, h:t.height, s:t.str.trim(), font:t.fontName }
  })
  const links = annotations.filter(a => a.dest?.[0]?.num).map(a => {
    const [x,b] = view.convertToViewportPoint(...a.rect)
    const [r,y] = view.convertToViewportPoint(...a.rect.slice(2))
    return { x,y,w:r-x,h:b-y,to:a.dest[0].num }
  })
  const raw = runs.some(t => t.s.includes('!!!!!!!!')) ? operators(await page.getOperatorList()) : ''
  return { n:page.pageNumber, ref:page.ref?.num, width:view.width, height:view.height, raw,runs,links }
}

// One request at a time bounds the image memory and lets the user cancel even
// during expensive piece recognition or move validation.
function processor(signal) {
  const worker = new Worker(new URL('./process.worker.js',import.meta.url), { type:'module' })
  let pending
  const close = () => {
    worker.terminate()
    pending?.reject(signal.reason || Error('문제 변환을 중지했어요.'))
    signal.removeEventListener('abort',close)
  }
  signal.addEventListener('abort',close,{ once:true })
  worker.onmessage = ({ data }) => {
    if (data.error) pending.reject(Error(data.error))
    else pending.resolve(data.result)
    pending = null
  }
  worker.onerror = () => pending?.reject(Error('문제 인식 도구를 열 수 없어요. 새로고침 후 다시 시도하세요.'))
  function run(message) {
    signal.throwIfAborted()
    return new Promise((resolve,reject) => {
      pending = { resolve,reject }
      worker.postMessage(message, message.gray ? [message.gray.buffer] : [])
    })
  }
  return { run,close }
}

async function image(page, width) {
  const canvas = document.createElement('canvas')
  try {
    await paint(page,canvas,width,1).promise
    const gray = grayscale(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height))
    return { gray,width:canvas.width,height:canvas.height }
  } finally { canvas.width = canvas.height = 0 }
}

// On scans OCR frequently corrupts the figurines in the key. Keep just the
// linked answer strip, so a solver can check the book even without its PDF.
export async function answerClips(doc,rows,signal,report) {
  const pages = new Map()
  for (const row of rows) {
    if (!row.answerBox) continue
    if (!pages.has(row.answerPage)) pages.set(row.answerPage,[])
    pages.get(row.answerPage).push(row)
  }
  // Keep the typical workbook below the Drive media update size, sharing
  // the space across all questions rather than dropping the last pages.
  let done = 0, budget = 3900000, remaining = 0
  for (const group of pages.values()) for (const row of group) remaining += 15+row.answerBox.h
  for (const [n,group] of pages) {
    signal.throwIfAborted()
    report('해답 이미지 정리',++done,pages.size)
    const page = await doc.getPage(n)
    const canvas = document.createElement('canvas')
    const clip = document.createElement('canvas')
    try {
      await paint(page,canvas,860,1).promise
      const k = canvas.width/page.getViewport({scale:1}).width
      for (const row of group) {
        const {x,y,w,h} = row.answerBox
        if (w<=0 || h<=0 || w*k>canvas.width) continue
        const share = budget*(15+h)/remaining
        remaining -= 15+h
        let data
        for (const scale of [1,.86,.72]) {
          clip.width = Math.ceil(w*k*scale)
          clip.height = Math.ceil(h*k*scale)
          clip.getContext('2d').drawImage(canvas,x*k,y*k,w*k,h*k,0,0,clip.width,clip.height)
          data = clip.toDataURL('image/webp',.6)
          if (data.startsWith('data:image/png')) data = clip.toDataURL('image/jpeg',.64)
          if (data.length <= share) break
        }
        if (data.length < Math.min(20000,budget) && data.startsWith('data:image/')) {
          row.clip = data
          budget -= data.length
        }
      }
    } finally {
      clip.width = clip.height = canvas.width = canvas.height = 0
      page.cleanup()
    }
  }
}

async function readImages(doc, rows, work, report, signal, samples, retry) {
  const pages = new Map()
  for (const row of rows) {
    if (row.box) {
      if (!pages.has(row.page)) pages.set(row.page,[])
      pages.get(row.page).push(row)
    }
  }
  let done = 0
  for (const [n, group] of pages) {
    signal.throwIfAborted()
    report(retry ? '고해상도로 기물 재인식' : '기물 인식',++done,pages.size)
    const page = await doc.getPage(n)
    try {
      const { width } = page.getViewport({ scale:1 })
      const pixels = await image(page,retry ? 2400 : 1800)
      const k = pixels.width/width
      const boxes = group.map(({ box:b }) => ({ x:b.x*k, y:b.y*k, size:b.size*k, height:(b.height || b.size)*k }))
      const found = await work.run({ ...pixels,boxes,samples })
      group.forEach((row,i) => Object.assign(row,found[i]))
    } finally { page.cleanup() }
  }
}

async function indexPages(doc,work,report,signal,plan) {
  const byRef = new Map(), all = [], chapters = new Map()
  const outline = await doc.getOutline().catch(() => null)
  function visit(items) {
    for (const item of items || []) {
      if (item.dest?.[0]?.num) chapters.set(item.dest[0].num,item.title)
      visit(item.items)
    }
  }
  visit(outline)
  let previous, chapter = ''
  const pages = Array.from({length:doc.numPages},(_,i) => i+1).filter(n => !plan || plan.include(n))
  let done = 0
  for (const n of pages) {
    signal.throwIfAborted()
    done++
    if (done===1 || done%5===0 || done===pages.length) report('문제와 해답 연결',done,pages.length)
    const page = await doc.getPage(n)
    try {
      const data = await readPage(page)
      chapter = chapters.get(data.ref) || chapter
      previous = collectAnswers(data,byRef,previous)
      const rows = diagrams(data)
      if (!rows.length) continue
      const meta = categorize(data,chapter)
      byRef.set(data.ref,rows)
      for (const [j,row] of rows.entries()) {
        Object.assign(row,{ page:n,slot:j+1,...meta })
        row.number ||= plan?.match(row)?.number || all.length+1
        if (row.kind === 'scan') row.turn = /흑|black/i.test(chapter) ? 'b' : 'w'
        all.push(row)
      }
    } finally { page.cleanup() }
  }
  // Exclude demonstration diagrams in prefaces and repeated game listings.
  const paired = all.filter(r => r.answerPage)
  if (paired.length) {
    const pairedPages = new Set(paired.map(r => r.page))
    const answerRefs = new Set(paired.map(r => r.to))
    return all.filter(r => {
      if (r.answerPage) return true
      // Keep a broken reciprocal link amongst known exercises visible for
      // repair. Don't silently use an unrelated answer from the next number.
      if (r.to && (pairedPages.has(r.page) || answerRefs.has(r.to))) {
        r.issue = '해답 연결 확인'
        return true
      }
      return false
    })
  }
  if (all.length) return all
  // Other scanned PDFs have neither font diagrams nor linked numbers.
  // Use the reader's general board detector and preserve every candidate
  // for manual correction rather than inventing an answer.
  const scans = plan ? [...plan.pages] : pages
  for (const [i,n] of scans.entries()) {
    signal.throwIfAborted()
    report('체스판 찾기',i+1,scans.length)
    const page = await doc.getPage(n)
    try {
      const thumb = await image(page,288)
      const scale = page.getViewport({ scale:1 }).width/thumb.width
      const boxes = await work.run({ ...thumb,locate:true })
      for (const [j,b] of boxes.entries()) {
        all.push({ page:n, slot:j+1, number:all.length+1, kind:'image', level:'미분류', topic:'전술',
          box:{ x:b.x*scale,y:b.y*scale,size:b.size*scale,height:(b.height || b.size)*scale } })
      }
    } finally { page.cleanup() }
  }
  return all
}

export async function convert(file,book,signal,report,targets,previous = []) {
  const task = file.prepared || loadPdf(file)
  let work, failure
  const destroy = () => task.destroy()?.catch(() => {})
  signal.addEventListener('abort',destroy,{ once:true })
  const stop = task.listen(error => { failure = error })
  try {
    signal.throwIfAborted()
    const doc = await task.promise
    signal.throwIfAborted()
    work = processor(signal)
    const plan = targets && retryPlan(targets,previous)
    let rows = await indexPages(doc,work,report,signal,plan)
    if (plan) {
      rows = rows.filter(row => {
        const old = plan.match(row)
        if (!old || row.kind!=='image' && old.number!==row.number || old.answerPage && row.answerPage!==old.answerPage) return false
        if (row.kind === 'scan') row.turn = old.fen.split(' ')[1]
        // A subset starts partway through the book. Keep the original
        // sequential number, chapter and level from the full traversal.
        row.number = old.number
        row.topic = old.topic
        row.level = old.level
        return true
      })
    }
    await answerClips(doc,rows,signal,report)
    await readImages(doc,rows,work,report,signal,bookSamples(book),!!plan)
    const checked = []
    for (let i=0; i<rows.length; i+=50) {
      report('수순 검증',i,rows.length)
      checked.push(...await work.run({ rows:rows.slice(i,i+50) }))
    }
    signal.throwIfAborted()
    return checked
  } catch (error) {
    throw failure || error
  } finally {
    stop()
    signal.removeEventListener('abort',destroy)
    work?.close()
    destroy()
  }
}
