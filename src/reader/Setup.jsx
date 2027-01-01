import { useContext, useRef, useState } from 'react'
import { DEFAULT_POSITION } from 'chess.js'
import { BoardLook } from '../themes/context'
import { boardProps } from '../themes/looks'
import Piece from '../themes/Piece'
import { Check, Eraser, Settings2, Undo2, X } from 'lucide-react'
import { boardSquares, squareAt } from '../boardMoves'
import { checkSetup, placePiece, setupFen, setupPieces } from './study'
import { Modal, Tool } from './controls'

const names = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' }
const name = symbol => symbol ? (symbol === symbol.toUpperCase() ? '백 ' : '흑 ') + names[symbol.toLowerCase()] : '빈 칸'
function Shape({ symbol }) {
  return <Piece color={symbol === symbol.toUpperCase() ? 'w' : 'b'} type={symbol.toLowerCase()} />
}

// A flick can suppress the next synthesized click. Finish a tap once at
// touchend, before replacing the toolbar, so it can't hit the button underneath.
function touchButton(button) {
  function finish(event) {
    if (!event.cancelable || event.touches.length || button.disabled) return
    const touch = event.changedTouches[0]
    event.preventDefault()
    if (button.contains(document.elementFromPoint(touch.clientX,touch.clientY))) button.click()
  }
  button.addEventListener('touchend',finish,{ passive:false })
  return () => button.removeEventListener('touchend',finish)
}

function FenDialog({ fen, set, close }) {
  const [input, change] = useState(fen)
  const [error, report] = useState('')
  const [, turn, rights = '-'] = input.trim().split(/\s+/)
  return <Modal title="FEN · 캐슬링" close={close}>
    <label>포지션 FEN<textarea rows={3} value={input} onChange={e => change(e.target.value)} /></label>
    <p>기물을 옮기면 캐슬링 권한이 초기화됩니다. 배치를 마친 뒤 설정하세요.</p>
    <div className="castling">
      {['K', 'Q', 'k', 'q'].map((c, i) => <label key={c}><input type="checkbox" checked={rights.includes(c)}
        onChange={() => change(setupFen(setupPieces(input.trim()), turn, [...'KQkq'].filter(f => f === c ? !rights.includes(f) : rights.includes(f)).join('')))} />
        {i < 2 ? '백 ' : '흑 '}{i % 2 ? '퀸사이드' : '킹사이드'}</label>)}
    </div>
    <button className="forest-btn wide" onClick={() => {
      try { set(checkSetup(input)); close() }
      catch (e) { report(e.message) }
    }}>배치 확인</button>
    {error && <p role="alert">{error}</p>}
  </Modal>
}

export default function Setup({ fen, orientation, apply, close, unsure = [] }) {
  const [history, update] = useState([fen])
  const [selected, select] = useState('K')
  const [advanced, toggle] = useState(false)
  const [error, report] = useState('')
  const [drag, showDrag] = useState(null)
  const [hint, showHint] = useState(true)
  const board = useRef(null)
  const pointer = useRef(null)
  const input = history.at(-1)
  const [, turn, rights] = input.split(' ')
  const look = useContext(BoardLook)
  const pieces = setupPieces(input)
  const original = setupPieces(fen)
  const squares = boardSquares(orientation)
  function set(value) {
    if (value !== input) update(prev => [...prev.slice(-80), value])
    report('')
  }
  function put(square, symbol, from) {
    if (square === from || (!from && (pieces[square] || '') === symbol)) return
    set(setupFen(placePiece(pieces, square, symbol, from), turn, ''))
  }
  function tap(symbol, from) {
    showHint(false)
    report('')
    if (from) put(from, symbol === selected ? '' : selected)
    else select(symbol)
  }

  // Capture on the initiating button so a palette drag can cross the PDF divider
  // and return to the board without causing a click, scroll or accidental move.
  function gestures(symbol, from) {
    return {
      onPointerDown(e) {
        if (!e.isPrimary || e.button !== 0 || pointer.current) return
        e.preventDefault()
        showHint(false)
        report('')
        pointer.current = { id: e.pointerId, symbol, from, x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onClick(e) { if (e.detail === 0) tap(symbol, from) },
    }
  }
  function target(e) {
    const rect = board.current.getBoundingClientRect()
    const to = squareAt(squares, rect, e.clientX, e.clientY)
    const erase = !to && !!document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-erase-piece]')
    return { rect, to, erase }
  }
  function move(e) {
    const p = pointer.current
    if (!p || p.id !== e.pointerId) return
    if (!p.moving && Math.hypot(e.clientX - p.x, e.clientY - p.y) < (e.pointerType === 'touch' ? 7 : 4)) return
    p.moving = true
    if (!p.symbol) return
    const { rect, to, erase } = target(e)
    board.current.style.setProperty('--drag-x', e.clientX - rect.left + 'px')
    board.current.style.setProperty('--drag-y', e.clientY - rect.top + 'px')
    if (!p.visible || p.to !== to || p.erase !== erase) {
      p.visible = true
      p.to = to
      p.erase = erase
      showDrag({ symbol: p.symbol, from: p.from, to, erase: erase && !!p.from })
    }
  }
  function cancel(e) {
    if (pointer.current?.id !== e.pointerId) return
    pointer.current = null
    showDrag(null)
  }
  function release(e) {
    const p = pointer.current
    if (!p || p.id !== e.pointerId) return
    cancel(e)
    if (!p.moving) return tap(p.symbol, p.from)
    if (!p.symbol) return
    const { to, erase } = target(e)
    if (to) {
      put(to, p.symbol, p.from)
      if (!p.from) select(p.symbol)
    } else if (erase && p.from) put(p.from, '')
  }
  function submit() {
    try { apply(checkSetup(input)) }
    catch (e) { report(e.message) }
  }
  return <section className="study-board setup" aria-label="기물 배치 편집"
    onPointerMove={move} onPointerUp={release} onPointerCancel={cancel} onLostPointerCapture={cancel}>
    <div className="board-toolbar">
      <Tool label="편집 취소" icon={X} ref={touchButton} onClick={close} />
      <Tool label="배치 실행 취소" icon={Undo2} disabled={history.length === 1}
        ref={touchButton} onClick={() => { update(history.slice(0,-1)); report('') }} />
      <button ref={touchButton} onClick={() => set(setupFen({}, turn, ''))}>비우기</button>
      <button ref={touchButton} onClick={() => set(DEFAULT_POSITION)}>시작 배치</button>
      <button className="active" ref={touchButton} onClick={submit}><Check size={16} />적용</button>
    </div>
    <div className="board-size">
      <div ref={board} className="board" {...boardProps(look)} role="group" aria-label="기물 배치">
        {squares.map((s, i) => <button key={s} data-square={s}
          className={['square', (i + Math.floor(i / 8)) % 2 ? 'dark' : 'light',
            pieces[s] && 'own', drag?.from === s && 'ghost', drag?.to === s && 'over'].filter(Boolean).join(' ')}
          data-uncertain={(unsure.includes(s) && original[s] === pieces[s]) || undefined}
          aria-label={s + ' ' + name(pieces[s])} {...gestures(pieces[s], s)}>
          {pieces[s] && <Shape symbol={pieces[s]} />}
          {i % 8 === 0 && <span className="rank">{s[1]}</span>}
          {i >= 56 && <span className="file">{s[0]}</span>}
        </button>)}
        {drag && <div className="held"><Shape symbol={drag.symbol} /></div>}
      </div>
      {hint && !error && !Object.keys(pieces).length && <div className="setup-hint">
        아래 기물을 끌어 놓거나<br />기물과 칸을 차례로 누르세요
      </div>}
      {error && <button className="floating-message" role="alert" onClick={() => report('')}>{error}</button>}
    </div>
    <div className="palette" role="group" aria-label="기물 선택">
      {'KQRBNPkqrbnp'.split('').map(s => <button key={s} aria-pressed={selected === s} aria-label={name(s)}
        {...gestures(s)}><Shape symbol={s} /></button>)}
      <Tool label="기물 지우기" icon={Eraser} aria-pressed={!selected} data-erase-piece="" data-over={drag?.erase || undefined}
        ref={touchButton} onClick={() => tap('')} />
    </div>
    <div className="setup-bottom">
      <div className="turn-options" role="group" aria-label="둘 차례">
        {['w', 'b'].map(t => <button key={t} aria-pressed={turn === t}
          ref={touchButton} onClick={() => { if (t !== turn) set(setupFen(pieces, t, rights)) }}>
          <i className={'stone ' + (t === 'w' ? 'white' : 'black')} />{t === 'w' ? '백' : '흑'} 차례</button>)}
      </div>
      <button ref={touchButton} onClick={() => toggle(true)}><Settings2 size={16} />FEN · 캐슬링</button>
    </div>
    {advanced && <FenDialog fen={input} set={set} close={() => toggle(false)} />}
  </section>
}
