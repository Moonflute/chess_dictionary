export const boardPositions = ['top', 'bottom', 'left', 'right']

// The existing view keys describe the screen, not the chosen split. Keep the
// original ratio when switching between a stacked and a side-by-side layout.
export function readerLayout(view, portrait) {
  const position = boardPositions.includes(view.position) ? view.position : portrait ? 'bottom' : 'right'
  const vertical = position === 'top' || position === 'bottom'
  const first = position === 'top' || position === 'left'
  const ratioKey = vertical === portrait ? 'ratio' : 'alternateRatio'
  return { position, vertical, first, ratioKey, ratio: view[ratioKey] ?? 50 }
}

export const validRatio = n => Number.isFinite(n) && n >= 25 && n <= 75

export function validView(view) {
  return !!view && Number.isFinite(view.zoom) && view.zoom >= .5 && view.zoom <= 4 &&
    validRatio(view.ratio) && (view.alternateRatio === undefined || validRatio(view.alternateRatio)) &&
    (view.position === undefined || boardPositions.includes(view.position)) &&
    ['trim', 'folded', 'fit'].every(k => view[k] === undefined || typeof view[k] === 'boolean')
}

// Ratios always measure the board. Pointer and keyboard directions refer to
// the divider on screen, so their sign changes when the board comes first.
export function resizeBoard(ratio, delta, first) {
  return Math.min(75, Math.max(25, Math.round(ratio + (first ? delta : -delta))))
}
