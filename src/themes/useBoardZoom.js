import { useEffect, useRef, useState } from 'react'
import { normalZoom, zoomAt } from './projection'

function point(e, rect) {
  return { x:(e.clientX - rect.left) / rect.width - .5, y:(e.clientY - rect.top) / rect.height - .5 }
}

function focus(points) {
  const [a,b] = points.values()
  if (!b) return { ...a, distance:1 }
  return {
    x:(a.x + b.x) / 2, y:(a.y + b.y) / 2,
    distance:Math.max(.01,Math.hypot(a.x - b.x,a.y - b.y)),
  }
}

export function useBoardZoom(board, enabled, bookZoom) {
  const local = useState(normalZoom)
  const [frame,setFrame] = bookZoom ?? local
  const points = useRef(new Map())
  const gesture = useRef(null)

  useEffect(() => {
    if (!enabled) return
    const element = board.current
    const active = points.current
    function wheel(e) {
      if (!e.deltaY || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      if (active.size) return
      const rect = element.getBoundingClientRect()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1
      const delta = Math.max(-240,Math.min(240,e.deltaY * unit))
      const at = point(e,rect)
      setFrame(prev => zoomAt(prev, Math.exp(-delta * .0018), at))
    }
    // React's delegated wheel listener is passive. Only consume wheel events
    // over a live board, never over the PDF, a settings preview or a flat board.
    element.addEventListener('wheel',wheel,{ passive:false })
    return () => {
      element.removeEventListener('wheel',wheel)
      gesture.current = null
      active.clear()
    }
  }, [enabled,setFrame,board])

  function start(e) {
    if (!enabled || e.target.closest('.view-tools')) return false
    const pan = e.pointerType === 'mouse' && e.button === 1 && frame.scale > 1
    if (e.pointerType !== 'touch' && !pan) return false
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.setPointerCapture(e.pointerId)
    points.current.set(e.pointerId,point(e,rect))
    if (points.current.size === 1 && !pan) return false
    e.preventDefault()
    gesture.current = { frame, rect, from:focus(points.current), pan }
    return true
  }

  function move(e) {
    if (!points.current.has(e.pointerId)) return
    const current = gesture.current
    points.current.set(e.pointerId,point(e,current?.rect ?? e.currentTarget.getBoundingClientRect()))
    if (!current || points.current.size !== (current.pan ? 1 : 2)) return
    const to = focus(points.current)
    setFrame(zoomAt(current.frame, to.distance / current.from.distance, current.from, to))
  }

  function end(e) {
    if (!points.current.delete(e.pointerId)) return
    gesture.current = null
    // If a third finger was lifted, start from the remaining pair without jumping.
    if (points.current.size === 2) {
      gesture.current = { frame, rect:e.currentTarget.getBoundingClientRect(), from:focus(points.current) }
    }
  }
  return { frame, start, move, end, reset:() => setFrame(normalZoom) }
}
