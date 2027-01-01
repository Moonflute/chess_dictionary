import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { SaveCamera } from './context'
import { homeCamera } from './looks'
import { projection, rotateCamera } from './projection'

export function useBoardView(canvas, look, men, flip, interactive) {
  const save = useContext(SaveCamera)
  const [stage, setStage] = useState(null)
  const [orbit, setOrbit] = useState(false)
  const [drag, setDrag] = useState(null)
  const wanted = look.view === 'three'
  const failed = wanted && stage === false
  const live = wanted && !!stage
  const pitch = drag?.pitch ?? look.pitch
  const yaw = drag?.yaw ?? look.yaw
  const controls = live && interactive
  const view = useMemo(() => live ? projection({ pitch,yaw }, controls) : null, [live,pitch,yaw,controls])

  useEffect(() => {
    if (!wanted) return
    const element = canvas.current
    let disposed = false, graphics
    const unavailable = () => {
      if (disposed) return
      element.removeEventListener('webglcontextlost', unavailable)
      graphics?.dispose()
      graphics = null
      setStage(false)
    }
    element.addEventListener('webglcontextlost', unavailable)
    import('./scene.js').then(({ createScene }) => {
      if (disposed) return
      graphics = createScene(element,unavailable)
      setStage(graphics)
    }).catch(unavailable)
    return () => {
      disposed = true
      element.removeEventListener('webglcontextlost', unavailable)
      graphics?.dispose()
      setStage(null)
      setOrbit(false)
      setDrag(null)
    }
  }, [wanted,canvas])

  useLayoutEffect(() => {
    if (view) stage.render({ view,men,design:look.sculpture,size:look.size,coordinates:look.coordinates,flip })
  }, [stage,view,men,look.sculpture,look.size,look.coordinates,flip])

  const adjustment = (p,e) => rotateCamera(p.camera,e.clientX - p.x,e.clientY - p.y,p.rect.width)
  return {
    wanted, failed, view, controls, pitch, yaw,
    turning:controls && orbit,
    toggle:() => setOrbit(!orbit),
    reset:() => { save?.(homeCamera); setOrbit(false) },
    hit:(rect,x,y) => stage.hit(rect,x,y),
    move:(p,e) => setDrag(adjustment(p,e)),
    cancel:() => setDrag(null),
    finish:(p,e) => { save?.(adjustment(p,e)); setDrag(null) },
  }
}
