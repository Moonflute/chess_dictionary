import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize, MoveHorizontal, Minus, Plus, RotateCw } from 'lucide-react'
import { loadPdf, paint } from './pdf'
import { Tool } from './controls'
import { locationOf } from './study'

const clamp = (x, low, high) => Math.min(high, Math.max(low, x))

// Only paint pages near the viewport. Replace the old canvas once the new one is ready.
function Paper({ doc, number, width, measure }) {
  const ref = useRef(null)
  const [failed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let cancelled = false, render, page
    const container = ref.current
    const timer = setTimeout(async () => {
      try {
        page = await doc.getPage(number)
        if (cancelled) return
        const size = page.getViewport({ scale: 1 })
        measure(number, size.height / size.width)
        const canvas = document.createElement('canvas')
        render = paint(page, canvas, width, Math.max(1.5, devicePixelRatio))
        await render.promise
        if (!cancelled) container.replaceChildren(canvas)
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
  return <>
    <div className="paper-image" ref={ref} />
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

function Pages({ doc, firstRatio, book, navigate }) {
  const { page, offset } = locationOf(book)
  const area = useRef(null)
  const pinch = useRef(null)
  const anchor = useRef(null)
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(false)
  const [box, resize] = useState({ width: 0, height: 0 })
  const [ratios, setRatios] = useState({})
  const [measure] = useState(() => (n, ratio) => setRatios(old =>
    old[n] === ratio || ratio === firstRatio ? old : { ...old, [n]: ratio }))
  const gap = 12
  const available = Math.max(1, box.width - gap * 2)
  const ratio = ratios[page] || firstRatio
  const width = Math.max(1, Math.floor(fit ? Math.min(available, (box.height - 2 * gap) / ratio) : available * zoom))
  const { pages, height } = useMemo(() => {
    const pages = []
    let height = 0
    for (let i = 1; i <= doc.numPages; i++) {
      const h = Math.round(width * (ratios[i] || firstRatio))
      pages.push({ number: i, top: height, h })
      height += h + gap
    }
    return { pages, height }
  }, [doc.numPages, width, ratios, firstRatio])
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
  }
  function distance(touches) {
    return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
  }
  const jump = n => {
    area.current.scrollLeft = 0
    navigate(n, 0)
  }
  return <div className="pdf-pane">
    <div className="pdf-tools">
      <div>
        <Tool label="이전 페이지" icon={ChevronLeft} disabled={page === 1} onClick={() => jump(page - 1)} />
        <PageNumber key={page} page={page} count={doc.numPages} jump={jump} />
        <Tool label="다음 페이지" icon={ChevronRight} disabled={page === doc.numPages} onClick={() => jump(page + 1)} />
      </div>
      <div>
        <Tool label="축소" icon={Minus} disabled={width / available <= .5} onClick={() => scaleBy(width / available - .2)} />
        <button className="zoom-label" onClick={() => scaleBy(1)} title="너비에 맞추기">{Math.round(width / available * 100)}%</button>
        <Tool label="확대" icon={Plus} disabled={width / available >= 4} onClick={() => scaleBy(width / available + .2)} />
        <Tool label={fit ? '너비에 맞추기' : '한 페이지 보기'} icon={fit ? MoveHorizontal : Maximize}
          onClick={() => { setFit(!fit); setZoom(1); jump(page) }} />
      </div>
    </div>
    <div className="pdf-scroll" ref={area} tabIndex={0} role="region" aria-label="PDF 본문" onScroll={scroll}
      onTouchStart={e => {
        if (e.touches.length === 2) pinch.current = { d: distance(e.touches), z: width / available }
      }}
      onTouchMove={e => {
        if (e.touches.length !== 2 || !pinch.current) return
        const rect = area.current.getBoundingClientRect()
        const [a, b] = e.touches
        scaleBy(pinch.current.z * distance(e.touches) / pinch.current.d,
          (a.clientX + b.clientX) / 2 - rect.left, (a.clientY + b.clientY) / 2 - rect.top)
      }} onTouchEnd={() => { pinch.current = null }}>
      {box.width > 0 && <div className="pages" style={{ height: scrollHeight, width: width + gap * 2 }}>
        {pages.filter(p => p.top + p.h > top - box.height * .7 && p.top < top + box.height * 1.7).map(p =>
          <div key={p.number} className="pdf-page" aria-label={p.number + '쪽'}
            style={{ top: p.top + gap, width, height: p.h }}>
            <Paper doc={doc} number={p.number} width={width} measure={measure} />
          </div>)}
      </div>}
    </div>
  </div>
}

export default function PdfPane({ file, ...props }) {
  const [pdf, setPdf] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let task, cancelled = false
    loadPdf(file).then(async loading => {
      task = loading
      if (cancelled) return task.destroy()
      const doc = await task.promise
      const first = await doc.getPage(1)
      const view = first.getViewport({ scale: 1 })
      if (!cancelled) setPdf({ doc, firstRatio: view.height / view.width })
    }).catch(() => { if (!cancelled) setError('PDF를 열 수 없습니다. 파일을 확인하세요.') })
    return () => { cancelled = true; task?.destroy() }
  }, [file])
  if (!pdf) return <div className="pane-status" role="status">{error || 'PDF 여는 중…'}</div>
  return <Pages {...props} {...pdf} />
}
