import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, FlipVertical2, Flag, RotateCcw, SlidersHorizontal } from 'lucide-react'
import Board from '../Board'
import { Cpu, ListPlus, GitBranch, Pencil, Eraser, Check, Grid2X2Plus } from 'lucide-react'
import EnginePanel from '../learning/EnginePanel'
import { colors } from '../learning/records'
import { moveBoard, numberedMove, replayBoard, setupFen } from './study'
import Setup from './Setup'
import { Modal, Tool } from './controls'

export default memo(function StudyBoard({ board, update, onQuiz }) {
  const { moves, cursor, fen, orientation, base, branches = [], shapes = [] } = board
  const game = useMemo(() => replayBoard(board), [board])
  const strip = useRef(null)
  const [editing, edit] = useState('')
  const [message, report] = useState('')
  const [panel, show] = useState('')
  const [color, choose] = useState(colors[1])
  const close = () => show('')
  const drawing = panel === 'draw'
  const current = shapes.filter(shape => shape.fen === game.fen())
  function draw(move) {
    const next = shapes.filter(s => s.fen !== game.fen() || s.move !== move)
    if (!current.some(s => s.move === move && s.color === color)) next.push({ fen: game.fen(), move, color })
    update({ ...board, shapes: next })
  }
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

  if (editing) return <Setup fen={editing} orientation={orientation} close={() => edit('')}
    apply={fen => { dispatch('edit', { fen }); edit('') }} />
  return <section className="study-board live-board" aria-label="학습 체스판">
    <div className="board-layout">
      {drawing ? <div className="board-toolbar drawing-tools">
        <div className="ink-colors">
          {colors.map((c,i) => <button key={c} aria-label={['노랑','빨강','초록','파랑','검정'][i]}
            aria-pressed={color === c} style={{ background: c }} onClick={() => choose(c)} />)}
        </div>
        <Tool icon={Eraser} label="현재 표시 지우기" disabled={!current.length}
          onClick={() => update({ ...board, shapes: shapes.filter(s => s.fen !== game.fen()) })}>
          <span className="side-label">지우기</span>
        </Tool>
        <Tool icon={Check} label="표시 완료" onClick={close}>완료</Tool>
      </div> : <div className="board-toolbar">
        <strong><i className={'stone ' + (white ? 'white' : 'black')} />
          {game.isCheckmate() ? '체크메이트' : game.isStalemate() ? '스테일메이트' :
            (white ? '백' : '흑') + ' 차례' + (game.isCheck() ? ' · 체크' : '')}
        </strong>
        <Tool icon={Cpu} label="Stockfish 분석" onClick={() => show('engine')}><span>분석</span></Tool>
        {onQuiz && <Tool icon={ListPlus} label="복습 문제 만들기" onClick={() => onQuiz(board)}><span>문제</span></Tool>}
        <Tool icon={GitBranch} label="기보 분기" aria-pressed={!!branches.length} onClick={() => show('branches')}>
          <span className="side-label">분기</span>
        </Tool>
        <Tool icon={Pencil} label="화살표와 칸 표시" onClick={() => show('draw')}>
          <span className="side-label">표시</span>
        </Tool>
        <Tool icon={SlidersHorizontal} label="배치 편집" onClick={() => edit(game.fen())}>
          <span className="top-label">배치 편집</span><span className="side-label">편집</span>
        </Tool>
        <Tool icon={FlipVertical2} label="판 뒤집기" onClick={() => dispatch('flip')}>
          <span className="side-label">뒤집기</span>
        </Tool>
      </div>}
      <div className="board-size">
        <Board key={orientation + game.fen() + drawing} game={game} last={game.history({ verbose: true }).at(-1)}
          shapes={current} onShape={drawing ? draw : null}
          orientation={orientation} onPlay={san => dispatch('play', { san })} onMessage={report} />
        {message && <div className="floating-message" role="status">{message}</div>}
      </div>
      <div className="move-row">
        <div ref={strip} className="move-strip">
          {drawing ? <span>탭하면 원, 끌면 화살표 · 다시 그리면 지워져요.</span> :
            !moves.length && <span>기물을 움직여 수를 두세요.</span>}
          {!drawing && moves.map((san, i) => <button key={i} aria-current={i === cursor - 1 ? 'step' : undefined}
            className={i >= cursor ? 'future' : ''} onClick={() => jump(i + 1)}>{numberedMove(fen, san, i)}</button>)}
        </div>
        {!drawing && <Tool icon={Grid2X2Plus} label="빈 판 배치" size={16}
          onClick={() => edit(setupFen({}, 'w', ''))}>
          <span className="top-label">빈 판 배치</span><span className="side-label">빈 판</span>
        </Tool>}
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
    </div>
    {panel === 'engine' && <EnginePanel close={close} game={game} orientation={orientation}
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
          <b>분기 {i + 1} · {line.cursor} / {line.moves.length}수</b>
          <small>{line.moves.map((m,n) => numberedMove(line.fen,m,n)).join(' ') || line.fen}</small>
        </button>
      </div>)}
    </Modal>}
  </section>
})
