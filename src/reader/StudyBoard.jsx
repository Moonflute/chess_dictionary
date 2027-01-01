import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Cpu, Flag, FlipVertical2,
  GitBranch, Grid2X2Plus, ListPlus, RotateCcw, SlidersHorizontal,
} from 'lucide-react'
import Board from '../Board'
import { ThemeButton } from '../themes/Appearance'
import EnginePanel from '../learning/EnginePanel'
import { DrawButton, DrawingActions, DrawingTools } from './BoardDrawing'
import { useBoardMarks } from './useBoardMarks'
import { moveBoard, numberedMove, replayBoard, setupFen, setupPieces } from './study'
import Setup from './Setup'
import { Modal, Tool } from './controls'

export default memo(function StudyBoard({ board, update, onQuiz, allowDiagram = false, bookZoom }) {
  const { moves, cursor, fen, orientation, base, diagram, branches = [] } = board
  const game = useMemo(() => board.diagram ? null : replayBoard(board), [board])
  const strip = useRef(null)
  const [editing, edit] = useState('')
  const [message, report] = useState('')
  const [panel, show] = useState('')
  const close = () => show('')
  const position = game?.fen() ?? fen
  const marks = useBoardMarks(board,update,position)
  const drawing = marks.active
  const white = game?.turn() === 'w'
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
    const row = strip.current
    if (!row) return
    const selected = row.querySelector('[aria-current]')
    const center = () => {
      row.scrollLeft = selected ? selected.offsetLeft + (selected.offsetWidth - row.clientWidth) / 2 : 0
    }
    center()
    const observer = new ResizeObserver(center)
    observer.observe(row)
    return () => observer.disconnect()
  }, [cursor, editing, moves, drawing])

  if (editing) return <Setup fen={editing} orientation={orientation} allowDiagram={allowDiagram} close={() => edit('')}
    apply={fen => { dispatch('edit', { fen }); edit('') }} />
  return <section className="study-board live-board" aria-label="학습 체스판">
    <div className="board-layout" onKeyDown={marks.onKeyDown}>
      {drawing ? <DrawingTools marks={marks} /> : <div className="board-toolbar">
        {diagram ? <strong>설명용 판</strong> : <strong><i className={'stone ' + (white ? 'white' : 'black')} />
          {game.isCheckmate() ? '체크메이트' : game.isStalemate() ? '스테일메이트' :
            (white ? '백' : '흑') + ' 차례' + (game.isCheck() ? ' · 체크' : '')}
        </strong>}
        <Tool icon={Cpu} label="Stockfish 분석" disabled={diagram} onClick={() => show('engine')}><span>분석</span></Tool>
        {onQuiz && <Tool icon={ListPlus} label="복습 문제 만들기" disabled={diagram} onClick={() => onQuiz(board)}><span>문제</span></Tool>}
        <Tool icon={GitBranch} label="기보 분기" aria-pressed={!!branches.length} onClick={() => show('branches')}>
          <span className="side-label">분기</span>
        </Tool>
        <DrawButton marks={marks} onStart={() => report('')} />
        <Tool icon={SlidersHorizontal} label="배치 편집" onClick={() => edit(position)}>
          <span className="top-label">배치 편집</span><span className="side-label">편집</span>
        </Tool>
        {bookZoom && <ThemeButton board />}
        <Tool icon={FlipVertical2} label="판 뒤집기" onClick={() => dispatch('flip')}>
          <span className="side-label">뒤집기</span>
        </Tool>
      </div>}
      <div className="board-size">
        <Board bookZoom={bookZoom} positionKey={orientation + position + drawing} game={game} diagram={diagram && setupPieces(fen)}
          last={game?.history({ verbose: true }).at(-1)}
          marks={marks}
          orientation={orientation} onPlay={game && (san => dispatch('play', { san }))} onMessage={report} />
        {message && <div className="floating-message" role="status">{message}</div>}
      </div>
      <div className="move-row">
        <div ref={strip} className="move-strip">
          {drawing ? <span>탭하면 칸 표시 · 끌면 화살표 · 한 번 더 그리면 삭제</span> :
            !moves.length && <span>{diagram ? '배치 편집으로 기물을 옮기세요.' : '기물을 움직여 보세요.'}</span>}
          {!drawing && moves.map((san, i) => <button key={i} aria-current={i === cursor - 1 ? 'step' : undefined}
            className={i >= cursor ? 'future' : ''} onClick={() => jump(i + 1)}>{numberedMove(fen, san, i)}</button>)}
        </div>
        {!drawing && <Tool icon={Grid2X2Plus} label="빈 판 배치" size={16}
          onClick={() => edit(setupFen({}, 'w', ''))}>
          <span className="top-label">빈 판 배치</span><span className="side-label">빈 판</span>
        </Tool>}
      </div>
      {drawing ? <DrawingActions marks={marks} /> : <div className="board-actions">
        <Tool icon={ChevronFirst} label="첫 위치" data-step="first" disabled={!cursor} onClick={() => jump(0)}>
          <span className="side-label">처음</span>
        </Tool>
        <Tool icon={ChevronLeft} label="한 수 무르기" data-step="back" disabled={!cursor} onClick={() => jump(cursor - 1)} />
        <Tool icon={ChevronRight} label="다시 두기" data-step="next" disabled={cursor === moves.length} onClick={() => jump(cursor + 1)} />
        <Tool icon={ChevronLast} label="마지막 수" data-step="last" disabled={cursor === moves.length} onClick={() => jump(moves.length)}>
          <span className="side-label">마지막</span>
        </Tool>
        <i />
        <Tool icon={Flag} label="기준 포지션 저장" data-step="save" aria-pressed={!!base} onClick={() => {
          dispatch('save'); report('현재 위치를 기준으로 저장했습니다.')
        }}>기준 저장</Tool>
        <Tool icon={RotateCcw} label="기준 포지션 복귀" data-step="return" disabled={!base} onClick={() => dispatch('return')}>복귀</Tool>
      </div>}
    </div>
    {panel === 'engine' && game && <EnginePanel close={close} game={game} orientation={orientation}
      quiz={onQuiz && (line => { close(); onQuiz(line) })}
      apply={(pv, step) => {
        const line = { fen, moves: [...moves.slice(0,cursor), ...pv], cursor: cursor + step }
        dispatch('branch', { line })
        close()
      }} />}
    {panel === 'branches' && <Modal title="기보 분기" close={close}>
      <p>수를 무르고 다른 수를 두거나 배치를 바꾸면 이전 기보가 여기에 남아요. 선택하면 마지막으로 보던 위치가 열립니다.</p>
      {branches.map((line, i) => <div className="record-row" key={i}>
        <button onClick={() => { dispatch('branch', { line }); close() }}>
          <b>분기 {i + 1} · {line.diagram ? '설명용 판' : line.cursor+' / '+line.moves.length+'수'}</b>
          <small>{line.moves.map((m,n) => numberedMove(line.fen,m,n)).join(' ') || line.fen}</small>
        </button>
      </div>)}
    </Modal>}
  </section>
})
