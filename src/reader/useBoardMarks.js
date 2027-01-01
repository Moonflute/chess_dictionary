import { useState } from 'react'
import { colors } from '../learning/records'
import { editMarks } from './study'

// Both the playable board and a book variation annotate the displayed FEN.
// Drawing on a preview never applies its moves to the page's saved game.
export function useBoardMarks(board, update, position) {
  const [active, setActive] = useState(false)
  const [color, choose] = useState(colors[1])
  const [history, remember] = useState([])
  const shapes = board.shapes || []
  const last = history.at(-1)
  // A new snapshot from Drive or a different position invalidates undo.
  const canUndo = last?.position === position && last.after === shapes
  function draw(move, ink) {
    const next = editMarks(shapes, position, move, ink)
    remember([...(canUndo ? history.slice(-29) : []), { position, before:shapes, after:next }])
    update({ ...board, shapes:next })
  }
  function undo() {
    if (!canUndo) return
    remember(history.slice(0, -1))
    update({ ...board, shapes:last.before })
  }
  function colorFor({ shiftKey, altKey, ctrlKey }) {
    return shiftKey ? colors[2] : altKey ? colors[3] : ctrlKey ? colors[1] : color
  }
  function keyboard(e) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      setActive(false)
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault()
      undo()
    }
  }
  return {
    active, setActive, color, choose, colorFor, draw, undo, canUndo,
    shapes:shapes.filter(shape => shape.fen === position),
    onKeyDown:active ? keyboard : undefined,
  }
}
