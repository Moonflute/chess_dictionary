// The orthographic camera and the interactive square grid share a projection.
// Project in board units so the result is independent of canvas resolution.
const rad = Math.PI / 180
export const normalZoom = { scale:1, x:0, y:0 }

// All offsets are fractions of the viewport, relative to its centre. Keep
// the point under the cursor (or between both fingers) fixed while scaling.
export function zoomAt(frame, factor, from, to = from) {
  const next = frame.scale * factor
  const scale = Math.abs(next - 1) < 1e-10 ? 1 : Math.max(.6, Math.min(3,next))
  const ratio = scale / frame.scale
  const limit = Math.max(0, (scale - 1) / 2)
  const bound = v => Math.max(-limit, Math.min(limit, v)) || 0
  const x = bound(to.x + (frame.x - from.x) * ratio)
  const y = bound(to.y + (frame.y - from.y) * ratio)
  if (scale === frame.scale && x === frame.x && y === frame.y) return frame
  return { scale, x, y }
}

export function projection({ pitch, yaw }, controls, zoom = normalZoom) {
  const a = yaw * rad, b = pitch * rad
  const cos = Math.cos(a), sin = Math.sin(a), rise = Math.sin(b), run = Math.cos(b)
  const band = controls ? .114 : 0
  const edge = 8.72 * (Math.abs(cos) + Math.abs(sin))
  const width = Math.max(edge, (edge * rise + 1.58 * run) / (1 - band)) / zoom.scale
  const scale = 8 / width
  const shift = zoom.x
  const offset = .43 * run / width - band / 2 * zoom.scale + zoom.y
  const matrix = [scale * cos, scale * sin * rise, -scale * sin, scale * cos * rise]
  return {
    width, shift, offset, matrix,
    transform:`translate(${shift * 100}%,${offset * 100}%) matrix(${matrix.join(',')},0,0)`,
    eye:[sin * run, rise, cos * run],
  }
}

export function projectSquare(squares, rect, x, y, view) {
  // A captured drag can leave the viewport while still over a cropped square.
  if (x < rect.left || y < rect.top || x >= rect.left + rect.width || y >= rect.top + rect.height) return null
  const [a,b,c,d] = view.matrix
  const dx = (x - rect.left) / rect.width - .5 - view.shift
  const dy = (y - rect.top) / rect.height - .5 - view.offset
  const det = a * d - b * c
  const col = Math.floor(4 + 8 * (dx * d - dy * c) / det)
  const row = Math.floor(4 + 8 * (dy * a - dx * b) / det)
  if (col >= 0 && col < 8 && row >= 0 && row < 8) return squares[row * 8 + col]
  return null
}

export function rotateCamera(camera, dx, dy, size) {
  const yaw = Math.round(camera.yaw - dx / size * 285)
  return {
    yaw: ((yaw + 180) % 360 + 360) % 360 - 180,
    pitch:Math.round(Math.min(76,Math.max(30,camera.pitch + dy / size * 85))),
  }
}
