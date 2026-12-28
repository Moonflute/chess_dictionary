// Detect ink at reduced resolution to ignore isolated specks and keep a safety margin.
export function contentBox(canvas) {
  const thumb = document.createElement('canvas')
  thumb.width = 320
  thumb.height = Math.min(800, Math.round(canvas.height * thumb.width / canvas.width))
  const { width:w, height:h } = thumb
  const ctx = thumb.getContext('2d')
  ctx.drawImage(canvas,0,0,w,h)
  const pixels = ctx.getImageData(0,0,w,h).data
  const cols = new Uint16Array(w), rows = new Uint16Array(h)
  for (let i=0; i<w*h; i++) {
    if (pixels[4*i] + pixels[4*i+1] + pixels[4*i+2] < 685) {
      cols[i%w]++
      rows[Math.floor(i/w)]++
    }
  }
  const limit = array => Math.max(0, Math.min(.22, (array.findIndex(n => n > 2)-5)/array.length))
  const x = limit(cols), y = limit(rows)
  return { x, y, w: 1-x-limit(cols.reverse()), h: 1-y-limit(rows.reverse()) }
}
