import { grayscale } from '../learning/recognition'

export function sample(source, width, height, box) {
  const target = document.createElement('canvas')
  target.width = width
  target.height = height
  const ctx = target.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  if (box) ctx.drawImage(source,box.x,box.y,box.size,box.size,0,0,width,height)
  else ctx.drawImage(source,0,0,width,height)
  return grayscale(ctx.getImageData(0,0,width,height))
}

export function newDetector() {
  return new Worker(new URL('../learning/locate.worker.js', import.meta.url), { type:'module' })
}

export function locatePage(worker, canvas, multiple = false) {
  const { width:w, height:h } = canvas
  const scale = Math.min(224/Math.min(w,h), 448/Math.max(w,h))
  const width = Math.max(1,Math.round(w*scale)), height = Math.max(1,Math.round(h*scale))
  const gray = sample(canvas,width,height)
  worker.postMessage({ gray, width, height, multiple }, [gray.buffer])
}

export function pageBox({ x,y,size }, canvas) {
  return { x:x*canvas.width, y:y*canvas.height, size:size*canvas.width }
}

// Use the existing PDF canvas only after the page settles. A fast page turn
// cancels both the pending timer and any in-flight work.
export function watchPage(container, complete) {
  let timer, worker
  function cancel() {
    clearTimeout(timer)
    worker?.terminate()
    worker = null
  }
  function schedule() {
    cancel()
    if (document.hidden) return
    timer = setTimeout(() => {
      try {
        const current = newDetector()
        worker = current
        current.onmessage = ({ data }) => {
          if (worker === current) complete(data)
        }
        current.onerror = () => {
          if (worker === current) cancel()
        }
        locatePage(current,container.firstElementChild,true)
      } catch {
        // Unsupported workers or canvas readback should never interrupt reading.
        cancel()
      }
    }, 300)
  }
  schedule()
  document.addEventListener('visibilitychange',schedule)
  return () => {
    document.removeEventListener('visibilitychange',schedule)
    cancel()
  }
}
