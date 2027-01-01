// The orthographic camera and the interactive square grid share a projection.
// Project in board units so the result is independent of canvas resolution.
const rad = Math.PI / 180
export function projection({ pitch, yaw }, controls) {
  const a = yaw * rad, b = pitch * rad
  const cos = Math.cos(a), sin = Math.sin(a), rise = Math.sin(b), run = Math.cos(b)
  const band = controls ? .114 : 0
  const edge = 8.72 * (Math.abs(cos) + Math.abs(sin))
  const width = Math.max(edge, (edge * rise + 1.58 * run) / (1 - band))
  const scale = 8 / width
  const offset = .43 * run / width - band / 2
  const matrix = [scale * cos, scale * sin * rise, -scale * sin, scale * cos * rise]
  return {
    width, offset, matrix,
    transform:`translateY(${offset * 100}%) matrix(${matrix.join(',')},0,0)`,
    eye:[sin * run, rise, cos * run],
  }
}

export function projectSquare(squares, rect, x, y, view) {
  const [a,b,c,d] = view.matrix
  const dx = (x - rect.left) / rect.width - .5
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
