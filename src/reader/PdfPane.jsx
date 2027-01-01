import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChessPawn, ChevronLeft, ChevronRight, Maximize, MoveHorizontal, Minus, Plus, RotateCw, Highlighter, ScanLine, Crop, Expand, Shrink, ListTree } from 'lucide-react'
import Ink, { InkTools } from './Ink'
import { contentBox } from './crop'
import { watchPage } from './diagrams'
import { pageRegions, savedBoards } from './diagramMemory'
import { colors } from '../learning/records'
import { loadPdf, paint } from './pdf'
import { rememberPage } from './pageCache'
import { Tool } from './controls'
import { boardAt, locationOf } from './study'
import { readTextPage } from './pageText'
import { continuationPoint, followPage, pageContext, previewAt, startingPoints } from './notation'
import { MovePicker } from './BookMoves'

const clamp = (x, low, high) => Math.min(high, Math.max(low, x))

// Only paint pages near the viewport. Replace the old canvas once the new one is ready.
function Paper({ doc, number, width, measure, detect, onDetected, snapshot, cache, bookId, dimensions }) {
  const ref = useRef(null)
  const [ready, setReady] = useState(false)
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!doc) return
    let cancelled = false, render, page
    const container = ref.current
    const timer = setTimeout(async () => {
      try {
        page = await doc.getPage(number)
        if (cancelled) return
        const size = page.getViewport({ scale: 1 })
        const canvas = document.createElement('canvas')
        render = paint(page, canvas, width, Math.max(1.5, devicePixelRatio))
        await render.promise
        if (!cancelled) {
          measure(number, size.height / size.width, contentBox(canvas))
          container.replaceChildren(canvas)
          setReady(true)
        }
      } catch {
        if (!cancelled) fail(true)
      }
    }, container.firstChild ? 130 : 0)
    return () => {
      clearTimeout(timer)
      cancelled = true
      render?.cancel()
      page?.cleanup()
    }
  }, [doc, number, width, measure, attempt])
  useEffect(() => {
    if (!ready || !cache || !dimensions) return
    return rememberPage(ref.current.firstChild, src => cache.save(bookId, { page: number, ...dimensions, src }))
  }, [ready, cache, bookId, number, dimensions])
  useEffect(() => {
    if (detect && ready) return watchPage(ref.current, boxes => onDetected(number, boxes))
  }, [detect, ready, number, onDetected])
  return <>
    <div className="paper-image" ref={ref} />
    {!ready && snapshot && <img className="paper-preview" alt={number + '쪽 미리보기'} src={snapshot.src} />}
    {!doc && !snapshot && <div className="pane-status" role="status">PDF 여는 중…</div>}
    {failed && <button className="pdf-retry" onClick={() => { fail(false); retry(attempt + 1) }}>
      <RotateCw size={16} />{number}쪽 다시 읽기
    </button>}
  </>
}

function PageNumber({ page, count, jump }) {
  const [value, edit] = useState(String(page))
  return <form onSubmit={e => {
    e.preventDefault()
    const number = clamp(parseInt(value, 10) || page, 1, count)
    edit(String(number))
    e.currentTarget.querySelector('input').blur()
    jump(number)
  }}>
    <input aria-label="페이지 번호" inputMode="numeric" value={value} onFocus={e => e.target.select()}
      onBlur={() => edit(String(page))} onChange={e => edit(e.target.value)} />
    <span>/ {count}</span>
  </form>
}

function Pages({ doc, firstRatio, book, navigate, update, view, saveView, scan, autoDetect, boardEnabled, full, fullscreen, preview, setPreview, snapshot, cache }) {
  const { page, offset } = locationOf(book)
  const numPages = doc?.numPages || book.count
  const [ratios, setRatios] = useState(null)
  const painted = !!ratios?.[page]
  const area = useRef(null)
  const pinch = useRef(null)
  const anchor = useRef(null)
  const [zoom, setZoom] = useState(view.zoom)
  const [fit, setFit] = useState(!!view.fit)
  const [tool, setTool] = useState('')
  const [found, setFound] = useState({})
  const onDetected = useCallback((number,boxes) => setFound(old => ({ ...old, [number]: boxes })), [])
  const regions = !doc || tool || !boardEnabled ? [] : pageRegions(savedBoards(book,page),autoDetect ? found[page] : [])
  const count = regions.length
  const saved = count === 1 && regions[0].key
  // Keep a few recent pages in memory so revisiting a scan doesn't require
  // another OCR pass. Neither extracted text nor tap targets enter the book.
  const [notation, setNotation] = useState([])
  const [picker, pick] = useState(null)
  const text = boardEnabled ? notation.find(item=>item.page===page) : null
  const activeToken = !preview?.pending && !preview?.carried ? preview?.lines[preview.index].tokens[preview.step-1]?.id : null
  const board = boardAt(book,page)
  const { point:continuation, missing } = useMemo(()=>{
    if (!text || preview?.pending) return {}
    if (preview?.carried) return { point:continuationPoint(preview,text.lines) }
    if (preview) return preview.point.continued ? { point:preview.point } : {}
    return pageContext(picker?.page===page ? book : null,notation,page,text.lines)
  },[text,preview,book,notation,page,picker])
  const rememberText = useCallback(data=>{
    setNotation(old=>{
      const rest = old.filter(item=>item.page!==page)
      return data ? [{ ...data,page },...rest.slice(0,7)] : rest
    })
  },[page])
  useEffect(()=>{
    if (!painted || !boardEnabled || text) return
    let stopped = false
    const timer = setTimeout(async ()=>{
      const result = await readTextPage(doc,page).catch(()=>({ lines:[],links:[],text:'',origin:'pdf' }))
      if (!stopped) rememberText(result)
    },180)
    return ()=>{ stopped = true; clearTimeout(timer) }
  },[painted,boardEnabled,doc,page,rememberText,text])
  useEffect(()=>{
    if (!missing) return
    let stopped=false
    const timer=setTimeout(async()=>{
      const prior=await readTextPage(doc,missing).catch(()=>({ lines:[],links:[],text:'',origin:'pdf' }))
      if (!stopped) setNotation(old=>[text,{ ...prior,page:missing },
        ...old.filter(item=>item.page!==page && item.page!==missing).slice(0,6)])
    },80)
    return ()=>{ stopped=true; clearTimeout(timer) }
  },[doc,missing,page,text])
  useEffect(()=>{
    if (!text || !preview?.pending) return
    const next=followPage(preview,text.lines)
    setPreview(current=>current===preview ? next : current)
  },[text,preview,setPreview])
  function openMoves(data) {
    setPreview({ ...data,page,trail:preview?.trail })
    pick(null)
  }
  function tapMove(target) {
    const point = (!preview?.carried && preview?.point) || continuation ||
      pageContext(book,notation,page,text.lines).point || startingPoints(board,[])[0]
    const trial = previewAt(point,text.lines,target)
    if (trial) openMoves(trial)
    else pick({ page,target })
  }
  const [color, setColor] = useState(colors[0])
  const [history, setHistory] = useState({ past: [], future: [] })
  const trim = view.trim
  function commit(key, value) {
    const change = { key, before: book.fields[key]?.value ?? null, value }
    setHistory(old => ({ past: [...old.past.slice(-99), change], future: [] }))
    update({ [key]: value })
  }
  function step(redo) {
    const { past, future } = history
    const change = redo ? future[0] : past.at(-1)
    const changedPage = Number(change.key.split(':')[1])
    if (changedPage !== page) jump(changedPage)
    update({ [change.key]: redo ? change.value : change.before })
    setHistory(redo ? { past: [...past, change], future: future.slice(1) }
      : { past: past.slice(0,-1), future: [change, ...future] })
  }
  const [box, resize] = useState({ width: 0, height: 0 })
  const [measure] = useState(() => (n, ratio, crop) => setRatios(old =>
    old?.[n] ? old : { ...old, [n]: { ratio, crop } }))
  const gap = 12
  const available = Math.max(1, box.width - gap * 2)
  const active = ratios?.[page] || (snapshot?.page === page && snapshot)
  const ratio = active ? active.ratio * (trim ? active.crop.h / active.crop.w : 1) : firstRatio
  const width = Math.max(1, Math.floor(fit ? Math.min(available, (box.height - 2 * gap) / ratio) : available * zoom))
  const { pages, height } = useMemo(() => {
    const pages = []
    let height = 0
    for (let i = 1; i <= numPages; i++) {
      const dimensions = ratios?.[i] || (snapshot?.page === i && snapshot)
      const crop = trim && dimensions?.crop
      const h = Math.round(width * (dimensions?.ratio || firstRatio) * (crop ? crop.h/crop.w : 1))
      pages.push({ number: i, top: height, h, crop })
      height += h + gap
    }
    return { pages, height }
  }, [numPages, width, ratios, firstRatio, trim, snapshot])
  // Allow the last page to stay at the top even when folding the board makes
  // the viewport taller than one whole page. A resize must not turn the page.
  const scrollHeight = Math.max(height + gap, pages.at(-1).top + box.height)
  const current = pages[page - 1]
  const top = current.top + offset * (current.h + gap)
  useLayoutEffect(() => {
    const el = area.current
    const observer = new ResizeObserver(() => resize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = area.current
    if (!box.width) return
    // Preserve the reading point when resizing. Do not round-trip fractional scroll positions.
    if (anchor.current) {
      const { x, y, left, scroll, oldWidth } = anchor.current
      el.scrollLeft = (left + x) * width / oldWidth - x
      el.scrollTop = (scroll + y - current.number * gap) * width / oldWidth + current.number * gap - y
      anchor.current = null
    } else if (Math.abs(el.scrollTop - top) > 1) el.scrollTop = top
  }, [width, top, box, current.number])

  function scroll(e) {
    const pos = e.currentTarget.scrollTop
    if (!box.width || Math.abs(pos - top) <= 1 ||
        box.width !== e.currentTarget.clientWidth || box.height !== e.currentTarget.clientHeight) return
    // Use the page under the top quarter of the viewport, even for short landscape pages.
    const point = pos + box.height * .25
    const next = pages.find(p => p.top + p.h + gap > point) || pages.at(-1)
    navigate(next.number, (pos - next.top) / (next.h + gap))
  }
  function scaleBy(target, x = box.width / 2, y = 0) {
    const el = area.current
    const next = clamp(target, .5, 4)
    if (Math.floor(available * next) !== width) {
      anchor.current = { x, y, oldWidth: width, scroll: el.scrollTop, left: el.scrollLeft }
    }
    setFit(false)
    setZoom(next)
    if (!pinch.current) saveView({ zoom: next, fit: false })
  }
  function distance(touches) {
    return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
  }
  const jump = n => {
    area.current.scrollLeft = 0
    navigate(n, 0)
  }
  return <div className="pdf-pane">
    {full && <button className="leave-focus" aria-label="집중 모드 종료" onClick={fullscreen}>
      <Shrink size={18} aria-hidden="true" />
    </button>}
    <div className="pdf-top"><div className="pdf-tools">
      <div>
        <Tool label="이전 페이지" icon={ChevronLeft} disabled={page === 1} onClick={() => jump(page - 1)} />
        <PageNumber key={page} page={page} count={numPages} jump={jump} />
        <Tool label="다음 페이지" icon={ChevronRight} disabled={page === numPages} onClick={() => jump(page + 1)} />
      </div>
      <div className="zoom-tools">
        <Tool label="축소" icon={Minus} disabled={width / available <= .5} onClick={() => scaleBy(width / available - .2)} />
        <button className="zoom-label" onClick={() => scaleBy(1)} title="너비에 맞추기">{Math.round(width / available * 100)}%</button>
        <Tool label="확대" icon={Plus} disabled={width / available >= 4} onClick={() => scaleBy(width / available + .2)} />
        <Tool label={fit ? '너비에 맞추기' : '한 페이지 보기'} icon={fit ? MoveHorizontal : Maximize}
          onClick={() => { setFit(!fit); setZoom(1); saveView({ zoom: 1, fit: !fit }); jump(page) }} />
      </div>
    </div>
    {tool ? <InkTools tool={tool} setTool={setTool} color={color} setColor={setColor}
      undo={history.past.length ? () => step(false) : null} redo={history.future.length ? () => step(true) : null}
      close={() => setTool('')} /> : <div className="page-actions">
      <Tool label="필기" icon={Highlighter} onClick={() => { setTool('highlight'); setColor(colors[0]) }}>필기</Tool>
      {boardEnabled && <Tool label="체스판 인식" icon={ScanLine} disabled={!doc} onClick={() => scan(doc, page)}>판 인식</Tool>}
      {boardEnabled && <Tool label="본문 기보" icon={ListTree} disabled={!doc} aria-pressed={!!text?.lines.length}
        onClick={()=>pick({ page })}>기보</Tool>}
      <div className="scan-alert" aria-live="polite">
        {count > 0 && <button className="found-board" data-short={saved ? '저장됨' : '판 ' + count + '개'}
          onClick={() => scan(doc,page,regions,count === 1 ? 0 : undefined)}
          aria-label={saved ? '저장한 판 불러오기' : count === 1 ? '체스판 발견 · 불러오기' : '체스판 ' + count + '개 중 선택'}>
          <ChessPawn size={17} aria-hidden="true" />
          <span>{saved ? '저장한 판 불러오기' : count === 1 ? '체스판 발견 · 불러오기' : '체스판 ' + count + '개 · 선택'}</span>
          <span>{saved ? '저장한 판' : count === 1 ? '판 불러오기' : '판 ' + count + '개'}</span>
        </button>}
      </div>
      <Tool label="여백 자르기" aria-pressed={!!trim} icon={Crop} onClick={() => saveView({ trim: !trim })}>여백</Tool>
      <Tool data-wide="" label={full ? '전체화면 종료' : '전체화면'} icon={full ? Shrink : Expand} onClick={fullscreen}>{full ? '종료' : '전체화면'}</Tool>
      <Tool data-focus="" label="집중 모드" icon={Expand} onClick={fullscreen}>집중</Tool>
    </div>}</div>
    <div className="pdf-scroll" ref={area} tabIndex={0} role="region" aria-label="PDF 본문" onScroll={scroll}
      onDoubleClick={e => {
        if (!tool && !e.target.closest('button') && !pinch.current) scaleBy(1)
      }}
      onTouchStart={e => {
        if (!tool && e.touches.length === 2) pinch.current = { d: distance(e.touches), z: width / available }
      }}
      onTouchMove={e => {
        if (e.touches.length !== 2 || !pinch.current) return
        const rect = area.current.getBoundingClientRect()
        const [a, b] = e.touches
        scaleBy(pinch.current.z * distance(e.touches) / pinch.current.d,
          (a.clientX + b.clientX) / 2 - rect.left, (a.clientY + b.clientY) / 2 - rect.top)
      }} onTouchEnd={() => {
        if (pinch.current) saveView({ zoom, fit: false })
        pinch.current = null
      }} onTouchCancel={() => { pinch.current = null }}>
      {box.width > 0 && <div className="pages" style={{ height: scrollHeight, width: width + gap * 2 }}>
        {pages.filter(p => ratios ? p.top + p.h > top - box.height * .7 && p.top < top + box.height * 1.7
          : p.number === page).map(p =>
          <div key={p.number} className="pdf-page" aria-label={p.number + '쪽'}
            style={{ top: p.top + gap, width, height: p.h }}>
            <div className="page-surface" style={p.crop ? { width: 100/p.crop.w + '%', height: 100/p.crop.h + '%',
              left: -100*p.crop.x/p.crop.w + '%', top: -100*p.crop.y/p.crop.h + '%' } : {}}>
              <Paper doc={doc} number={p.number} width={Math.round(width/(p.crop?.w || 1))} measure={measure}
                snapshot={snapshot?.page === p.number ? snapshot : null} cache={p.number === page ? cache : null}
                bookId={book.id} dimensions={ratios?.[p.number]}
                detect={autoDetect && !tool && p.number === page && !found[page]} onDetected={onDetected} />
              {p.number === page && regions.map((box,i) =>
                <button className="diagram-target" key={i} aria-label={i+1 + '번 체스판 불러오기'}
                  style={{ left:box.x*100+'%', top:box.y*100+'%', width:box.size*100+'%',
                    height:box.height && box.height*100+'%' }}
                  onClick={() => scan(doc,page,regions,i)} />)}
              {p.number===page && !tool && text?.links.map(({ id,san,x,y,w,h },i)=>
                <button className="pdf-move" key={i} aria-label={'본문 '+san+' 재생'} aria-current={activeToken===id ? 'step' : undefined}
                  style={{ left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%' }}
                  onClick={()=>tapMove(id)} />)}
              <Ink book={book} number={p.number} commit={commit} tool={tool} color={color} />
            </div>
          </div>)}
      </div>}
    </div>
    {boardEnabled && picker?.page===page && <MovePicker doc={doc} page={page} board={board} saved={regions} data={text}
      continuation={continuation} replace={rememberText} open={openMoves} target={picker.target} close={()=>pick(null)} />}
  </div>
}

function onlineError(error) {
  if (error.name === 'AbortError') return 'Drive 연결이 만료됐어요. 다시 연결해서 이어 읽으세요.'
  if (error.name === 'Error' && error.message) return error.message
  return 'Drive에서 PDF를 읽지 못했어요. 인터넷 연결을 확인하고 다시 시도하세요.'
}

export default function PdfPane({ file, cache, retryOnline, ...props }) {
  const [pdf, setPdf] = useState(null)
  const [error, setError] = useState('')
  const [retrying, setRetrying] = useState(false)
  const retry = useRef(null)
  async function reconnect() {
    const task = new AbortController()
    retry.current = task
    setRetrying(true)
    try { await retryOnline(task.signal) }
    catch (error) { if (!task.signal.aborted) setError(onlineError(error)) }
    finally { if (!task.signal.aborted) setRetrying(false) }
  }
  const [openingPage] = useState(() => locationOf(props.book).page)
  const [snapshot, setSnapshot] = useState(null)
  const bookId = props.book.id
  useEffect(() => {
    let cancelled = false
    cache?.load(bookId, openingPage).then(image => {
      if (!cancelled && image) setSnapshot(image)
    })
    const task = file.prepared || loadPdf(file)
    const unsubscribe = task.listen(reason => {
      if (!cancelled) setError(file.online ? onlineError(reason) : '저장된 PDF의 일부를 읽지 못했어요. 기기 저장 공간과 원본을 확인하세요.')
    })
    task.promise.then(async doc => {
      if (cancelled) return
      const first = await doc.getPage(openingPage)
      const view = first.getViewport({ scale: 1 })
      if (!cancelled) setPdf({ doc, firstRatio: view.height / view.width })
    }).catch(reason => {
      if (!cancelled) setError(old => old || (file.online ? onlineError(reason) : 'PDF를 열 수 없습니다. 파일을 확인하세요.'))
    })
    return () => {
      cancelled = true
      retry.current?.abort()
      unsubscribe()
      if (!file.prepared) task.destroy()?.catch(() => {})
    }
  }, [file, openingPage, bookId, cache])
  if (error && file.online) return <div className="pane-status online-error" role="status">
    {file.fromCache && snapshot?.page === locationOf(props.book).page &&
      <img className="cached-page" src={snapshot.src} alt={snapshot.page + '쪽 미리보기'} />}
    <p>{error}</p>
    <button className="quiet-btn" disabled={retrying} onClick={reconnect}>
      <RotateCw size={16} />{retrying ? '연결 중…' : 'Drive에서 다시 읽기'}
    </button>
  </div>
  if ((!pdf && !snapshot) || error) return <div className="pane-status" role="status">{error || 'PDF 여는 중…'}</div>
  return <Pages key={props.viewKey} {...props} doc={pdf?.doc} firstRatio={pdf?.firstRatio || snapshot.ratio}
    snapshot={snapshot} cache={cache} />
}
