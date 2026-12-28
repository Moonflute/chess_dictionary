import { useRef, useState } from 'react'
import { Check, Eraser, Highlighter, PenLine, Redo2, Underline, Undo2 } from 'lucide-react'
import { colors } from '../learning/records'
import { Tool } from './controls'

export function InkTools({ tool, setTool, color, setColor, undo, redo, close }) {
  const [picking, pick] = useState(false)
  return <div className={'ink-tools' + (picking ? ' picking' : '')} role="toolbar" aria-label="PDF 필기 도구">
    {[[Highlighter,'형광펜','highlight'], [PenLine,'펜','pen'], [Underline,'밑줄','underline'], [Eraser,'지우개','erase']]
      .map(([Icon,label,key]) => <Tool key={key} icon={Icon} label={label} aria-pressed={tool === key}
        onClick={() => { setTool(key); if (key === 'highlight') setColor(colors[0]); else if (key !== 'erase') setColor(colors[4]) }} />)}
    <button className="ink-picker" aria-label="필기 색상" aria-expanded={picking} onClick={() => pick(!picking)}>
      <i style={{ background: color }} />
    </button>
    <div className="ink-colors">
      {colors.map((c,i) => <button key={c} aria-label={['노랑','빨강','초록','파랑','검정'][i]} aria-pressed={color === c}
        style={{ background: c }} onClick={() => { pick(false); setColor(c); if (tool === 'erase') setTool('pen') }} />)}
    </div>
    <Tool icon={Undo2} label="필기 실행 취소" disabled={!undo} onClick={undo} />
    <Tool icon={Redo2} label="필기 다시 실행" disabled={!redo} onClick={redo} />
    <Tool icon={Check} label="필기 완료" onClick={close}>완료</Tool>
  </div>
}

function Stroke({ stroke, id, erase }) {
  const { tool, points, color } = stroke
  const path = tool === 'underline' || tool === 'highlight' ? [points[0], points.at(-1)] : points
  const coords = path.length === 1 ? [path[0],path[0]].join(' ') : path.join(' ')
  return <>
    <polyline data-ink={id} stroke={color} opacity={tool === 'highlight' ? .43 : 1} points={coords}
      strokeWidth={tool === 'highlight' ? 195 : 32} strokeLinecap="round" strokeLinejoin="round" />
    {erase && <polyline data-hit={id} points={coords} stroke="transparent" vectorEffect="non-scaling-stroke"
      strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />}
  </>
}

export default function Ink({ book, number, tool, color, commit }) {
  const live = useRef(null)
  const [draft, setDraft] = useState(null)
  const prefix = 'ink:' + number + ':'
  const strokes = Object.entries(book.fields).filter(([id,f]) => id.startsWith(prefix) && f.value)
  if (!tool && !strokes.length) return null
  function point(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    const round = n => Math.round(10000 * Math.min(1, Math.max(0,n)))
    return [round((e.clientX - rect.left) / rect.width), round((e.clientY - rect.top) / rect.height)]
  }
  function draw(e) {
    const path = live.current
    if (!path || path.pointer !== e.pointerId) return
    if (tool === 'erase') {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.dataset
      const target = hit?.hit || hit?.ink
      if (target?.startsWith(prefix) && !path.erased.has(target)) {
        path.erased.add(target)
        commit(target, null)
      }
      return
    }
    const last = path.points.at(-1)
    const p = point(e)
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 6) return
    if (path.points.length < 4096) path.points.push(p)
    setDraft({ tool, color, points: path.points })
  }
  function end(e) {
    if (live.current?.pointer !== e.pointerId) return
    draw(e)
    const points = live.current.points
    if (points.length) commit(prefix + crypto.randomUUID(), { tool, color, points:
      tool === 'pen' ? points : [points[0], points.at(-1)] })
    live.current = null
    setDraft(null)
  }
  return <svg className={'ink-layer ' + tool} viewBox="0 0 10000 10000" preserveAspectRatio="none" aria-hidden="true"
    onPointerDown={e => {
      if (!tool || !e.isPrimary || e.button) return
      e.currentTarget.setPointerCapture(e.pointerId)
      live.current = { pointer: e.pointerId, points: [], erased: new Set() }
      draw(e)
    }} onPointerMove={draw} onPointerUp={end} onPointerCancel={() => { live.current = null; setDraft(null) }}>
    {strokes.map(([id, field]) => <Stroke key={id} id={id} stroke={field.value} erase={tool === 'erase'} />)}
    {draft && <Stroke stroke={draft} />}
  </svg>
}
