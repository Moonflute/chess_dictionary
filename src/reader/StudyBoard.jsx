import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, FlipVertical2, Flag, RotateCcw, SlidersHorizontal } from 'lucide-react'
import Board from '../Board'
import { moveBoard, numberedMove, replayBoard } from './study'
import Setup from './Setup'
import { Tool } from './controls'

export default memo(function StudyBoard({ board, update }) {
  const { moves, cursor, fen, orientation, base } = board
  const game = useMemo(() => replayBoard(board), [board])
  const strip = useRef(null)
  const [editing, edit] = useState(false)
  const [message, report] = useState('')
  const white = game.turn() === 'w'
  function dispatch(type, extra) {
    report('')
    update(moveBoard(board, { type, ...extra }))
  }
  function jump(cursor) { dispatch('seek', { cursor }) }

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => report(''), 2300)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    if (!strip.current) return
    const selected = strip.current.querySelector('[aria-current]')
    strip.current.scrollLeft = selected ? selected.offsetLeft - strip.current.clientWidth / 2 : 0
  }, [cursor, editing, moves])

  if (editing) return <Setup fen={game.fen()} orientation={orientation} close={() => edit(false)}
    apply={fen => { dispatch('edit', { fen }); edit(false) }} />
  return <section className="study-board" aria-label="학습 체스판">
    <div className="board-toolbar">
      <strong><i className={'stone ' + (white ? 'white' : 'black')} />
        {game.isCheckmate() ? '체크메이트' : game.isStalemate() ? '스테일메이트' :
          (white ? '백' : '흑') + ' 차례' + (game.isCheck() ? ' · 체크' : '')}
      </strong>
      <Tool icon={SlidersHorizontal} label="배치 편집" onClick={() => edit(true)}>배치 편집</Tool>
      <Tool icon={FlipVertical2} label="판 뒤집기" onClick={() => dispatch('flip')} />
    </div>
    <div className="board-size">
      <Board key={orientation + game.fen()} game={game} last={game.history({ verbose: true }).at(-1)}
        orientation={orientation} onPlay={san => dispatch('play', { san })} onMessage={report} />
      {message && <div className="floating-message" role="status">{message}</div>}
    </div>
    <div ref={strip} className="move-strip">
      {!moves.length && <span>기물을 움직이면 여기에 기보가 기록됩니다.</span>}
      {moves.map((san, i) => <button key={i} aria-current={i === cursor - 1 ? 'step' : undefined}
        className={i >= cursor ? 'future' : ''} onClick={() => jump(i + 1)}>{numberedMove(fen, san, i)}</button>)}
    </div>
    <div className="board-actions">
      <Tool icon={ChevronFirst} label="첫 위치" disabled={!cursor} onClick={() => jump(0)} />
      <Tool icon={ChevronLeft} label="한 수 무르기" disabled={!cursor} onClick={() => jump(cursor - 1)} />
      <Tool icon={ChevronRight} label="다시 두기" disabled={cursor === moves.length} onClick={() => jump(cursor + 1)} />
      <Tool icon={ChevronLast} label="마지막 수" disabled={cursor === moves.length} onClick={() => jump(moves.length)} />
      <i />
      <Tool icon={Flag} label="기준 포지션 저장" aria-pressed={!!base} onClick={() => {
        dispatch('save'); report('현재 위치를 기준으로 저장했습니다.')
      }}>기준 저장</Tool>
      <Tool icon={RotateCcw} label="기준 포지션 복귀" disabled={!base} onClick={() => dispatch('return')}>복귀</Tool>
    </div>
  </section>
})
