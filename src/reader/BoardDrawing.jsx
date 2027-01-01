import { Check, Eraser, Pencil, Undo2 } from 'lucide-react'
import { colors } from '../learning/records'
import { Tool } from './controls'

export function DrawButton({ marks, onStart }) {
  return <Tool icon={Pencil} label="체스판 그리기" data-draw=""
    title="그리기 · 탭으로 칸 표시, 드래그로 화살표 (마우스 오른쪽 버튼으로 바로 그리기)"
    onClick={() => { onStart(); marks.setActive(true) }}>
    <span>그리기</span>
  </Tool>
}

export function DrawingTools({ marks }) {
  return <div className="board-toolbar drawing-tools">
    <strong><Pencil size={16} />그리기</strong>
    <div className="board-colors" role="group" aria-label="그리기 색상">
      {colors.map((c,i) => <button key={c} aria-label={['노랑','빨강','초록','파랑','검정'][i]}
        autoFocus={marks.color === c} aria-pressed={marks.color === c} onClick={() => marks.choose(c)}>
        <span style={{ background:c }}>
          {marks.color === c && <Check size={15} strokeWidth={3} color={i === 4 ? 'white' : '#102a23'} />}
        </span>
      </button>)}
    </div>
  </div>
}

export function DrawingActions({ marks }) {
  return <div className="draw-actions">
    <Tool icon={Undo2} label="그리기 실행 취소" disabled={!marks.canUndo} onClick={marks.undo}>취소</Tool>
    <Tool icon={Eraser} label="현재 표시 지우기" disabled={!marks.shapes.length} onClick={() => marks.draw()}>지우기</Tool>
    <Tool icon={Check} label="그리기 완료" onClick={() => marks.setActive(false)}>완료</Tool>
  </div>
}
