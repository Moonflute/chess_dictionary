import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { loadPdf, paint } from '../reader/pdf.js'
import { bookSamples } from '../reader/diagramMemory.js'
import { onlinePdf } from '../reader/onlinePdf.js'
import { grayscale, readDiagram } from '../learning/recognition.js'
import { categorize, collectAnswers, diagrams, fontPreview, previewRegion, printedBox, sourceBox } from './extract.js'
import { retryPlan } from './management.js'
import { pendingCorrections, problemKey } from './store.js'
import { learnTiles } from './corrections.js'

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

const scaleBox = (box,k) => ({ x:box.x*k, y:box.y*k, size:box.size*k, height:(box.height || box.size)*k })

async function detectedBoxes(page,work) {
  const thumb = await image(page,288)
  const scale = page.getViewport({ scale:1 }).width/thumb.width
  const boxes = await work.run({ ...thumb,locate:true })
  return boxes.map(box => scaleBox(box,scale))
}

// The first version of the bank stored page and slot but no crop. Rebuild
// just that page with the same PDF anchors and detection order as conversion.
async function originalBoxes(page,work,previewSlot) {
  const data = await readPage(page)
  const rows = diagrams(data)
  if (rows.length && rows.every(row=>row.box)) return rows.map(row=>row.box)
  const boxes = await detectedBoxes(page,work)
  if (!rows.length) return boxes
  return rows.map((row,i)=>printedBox(row.anchor,boxes) ??
    (i+1===previewSlot ? fontPreview(data,row.kind,i) : undefined))
}

async function readCorrections(doc,work,signal,requests,report) {
  const pages = new Map(), results = []
  for (const request of requests) {
    const n = request.row.page
    if (!pages.has(n)) pages.set(n,[])
    pages.get(n).push(request)
  }
  let done = 0
  for (const [n,group] of pages) {
    signal.throwIfAborted()
    report?.('수정한 기물 모양 확인',++done,pages.size)
    if (n>doc.numPages) continue
    const page = await doc.getPage(n)
    try {
      const boxes = group.some(r=>!r.row.box) ? await originalBoxes(page,work) : []
      const view = page.getViewport({ scale:1 })
      const inputs = group.map(r=>({ ...r,box:sourceBox(view,r.row,boxes) })).filter(r=>r.box)
      if (!inputs.length) continue
      const pixels = await image(page,1800)
      for (const { row,edit,key,box } of inputs) {
        signal.throwIfAborted()
        const { tiles } = readDiagram(pixels.gray,pixels.width,pixels.height,scaleBox(box,pixels.width/view.width))
        results.push({ key,edit,learned:learnTiles(row,edit,tiles) })
      }
    } finally { page.cleanup() }
  }
  return results
}

// Preview and correction learning use the same private PDF without opening
// the reader, changing progress or initiating interactive authorization.
async function withSourcePdf(shelf,bookId,signal,read) {
  signal.throwIfAborted()
  const book = shelf.find(bookId)
  if (!book) return
  let file = shelf.cached.has(book.id) && await shelf.storage.getFile(book.id,{forReading:true})
  if (!file) file = await shelf.localPdf(book)
  if (!file) {
    const parent = shelf.parentOf(book)
    if (!book.fileId || !navigator.onLine) return
    const drive = await shelf.pdfConnection(parent)
    if (!drive?.token) return
    file = await onlinePdf(drive,book.fileId,parent,book.id,signal,{memory:shelf.pdfMemory,reconnect:shelf.pdfConnection})
  }
  signal.throwIfAborted()
  const task = loadPdf(file)
  const destroy = () => task.destroy()?.catch(() => {})
  signal.addEventListener('abort',destroy,{ once:true })
  let work
  try {
    const doc = await task.promise
    signal.throwIfAborted()
    return await read(doc,() => work ??= processor(signal))
  } finally {
    work?.close()
    signal.removeEventListener('abort',destroy)
    destroy()
  }
}

export async function captureCorrections(shelf,bookId,requests,signal = AbortSignal.timeout(30000)) {
  return await withSourcePdf(shelf,bookId,signal,(doc,worker) =>
    readCorrections(doc,requests.some(r=>!r.row.box) ? worker() : null,signal,requests)) || []
}

export function problemPreview(shelf,row,signal) {
  return withSourcePdf(shelf,row.bookId,signal,async (doc,worker) => {
    const page = await doc.getPage(row.page)
    const canvas = document.createElement('canvas')
    try {
      signal.throwIfAborted()
      const view = page.getViewport({ scale:1 })
      let boxes = []
      if (!row.box) {
        try { boxes = await originalBoxes(page,worker(),row.slot) }
        catch { signal.throwIfAborted() } // Still show the page if detection failed.
      }
      const { x,y,width,height,whole } = previewRegion(view,sourceBox(view,row,boxes))
      // Render the printed artwork directly, without recognition filters or
      // allocating a full page at the resolution needed for a small diagram.
      const scale = Math.min(8,(whole ? 2048 : 1024)/Math.max(width,height))
      canvas.width = Math.ceil(width*scale)
      canvas.height = Math.ceil(height*scale)
      const viewport = page.getViewport({ scale, offsetX:-x*scale, offsetY:-y*scale })
      await page.render({ canvas,viewport }).promise
      signal.throwIfAborted()
      const blob = await new Promise(resolve=>canvas.toBlob(resolve))
      if (blob) return { blob,whole }
    } finally {
      canvas.width = canvas.height = 0
      page.cleanup()
    }
  })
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
    if (!row.fixedFen && (row.box || (samples.length && row.anchor && row.position))) {
      if (!pages.has(row.page)) pages.set(row.page,[])
      pages.get(row.page).push(row)
    }
  }
  let done = 0
  for (const [n, rows] of pages) {
    signal.throwIfAborted()
    report(retry ? '고해상도로 기물 재인식' : '기물 인식',++done,pages.size)
    const page = await doc.getPage(n)
    try {
      const detected = rows.some(row=>!row.box) ? await detectedBoxes(page,work) : []
      const group = rows.map(row=>({ row,box:row.box || printedBox(row.anchor,detected) })).filter(r=>r.box)
      if (!group.length) continue
      const { width } = page.getViewport({ scale:1 })
      const pixels = await image(page,retry ? 2400 : 1800)
      const k = pixels.width/width
      const boxes = group.map(({ box }) => scaleBox(box,k))
      const positions = group.map(({ row }) => row.position)
      const found = await work.run({ ...pixels,boxes,samples,positions })
      group.forEach(({ row },i) => Object.assign(row,found[i]))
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
      const boxes = await detectedBoxes(page,work)
      for (const [j,b] of boxes.entries()) {
        all.push({ page:n, slot:j+1, number:all.length+1, kind:'image', level:'미분류', topic:'전술',
          box:b })
      }
    } finally { page.cleanup() }
  }
  return all
}

export async function convert(file,book,signal,report,targets,previous = [],log = {},remember) {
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
    // Recover earlier bank edits (including edits saved offline) before
    // scanning even the first target. A retry can target a different page.
    const pending = pendingCorrections(book.id,previous,log)
    if (pending.length && remember) {
      const learned = await readCorrections(doc,work,signal,pending,report)
      signal.throwIfAborted()
      log = remember(learned)
    }
    for (const row of rows) {
      const edit = log[problemKey(book.id,row)+':edit']?.value
      if (edit?.positionOnly) {
        row.fixedFen = edit.fen
        const [position,turn] = edit.fen.split(' ')
        Object.assign(row,{ position,turn })
      }
    }
    await answerClips(doc,rows,signal,report)
    await readImages(doc,rows,work,report,signal,bookSamples(book,log),!!plan)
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
