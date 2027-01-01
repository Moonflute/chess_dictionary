import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { BoardLook } from './themes/context'
import { boardProps } from './themes/looks'
import { Hand, Orbit, RotateCcw } from 'lucide-react'
import { useBoardView } from './themes/useBoardView'
import { projectSquare } from './themes/projection'
import { playMoveSound } from './themes/moveSound'
import Piece from './themes/Piece'
import { boardSquares, knightTransform, legalTargets, squareAt } from './boardMoves'
import './Board.css'

const labels = { p: '폰', r: '룩', n: '나이트', b: '비숍', q: '퀸', k: '킹' }

function Arrow({ squares, move, color }) {
  const a = squares.indexOf(move.slice(0, 2))
  const b = squares.indexOf(move.slice(2, 4))
  const dx = b % 8 - a % 8
  const dy = Math.floor(b / 8) - Math.floor(a / 8)
  const length = Math.hypot(dx, dy) * 100 - 9
  const turn = color && knightTransform(dx, dy)
  return <svg className="preview" aria-hidden="true" viewBox="0 0 800 800" preserveAspectRatio="none">
    <g transform={`translate(${a % 8 * 100 + 50} ${Math.floor(a / 8) * 100 + 50})`}>
      {a === b ? <>
        <rect x="-50" y="-50" width="100" height="100" fill={color} stroke="none" opacity=".4" />
        <circle r="43" stroke={color} strokeWidth="8" fill="none" />
      </> : turn ?
        <path transform={turn} fill={color} d="M18 -9H209V55H224L200 91L176 55H191V9H18Z" /> :
        <path transform={`rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`} fill={color}
          d={`M18 -9H${length - 36}V-23L${length} 0l-36 23V9H18Z`} />}
    </g>
  </svg>
}

function Promotion({ moves, cancel, play }) {
  const dialog = useRef(null)
  useEffect(() => { dialog.current.showModal() }, [])
  return <dialog className="promotion" ref={dialog} aria-label="승격할 기물" onCancel={cancel}>
    <h2>승격할 기물</h2>
    <div>{moves.map(m => <button key={m.promotion} onClick={() => play(m.san)}>
      <Piece color={m.color} type={m.promotion} />{labels[m.promotion]}
    </button>)}</div>
    <button onClick={cancel}>취소</button>
  </dialog>
}

export default function Board({ game, diagram, last, orientation, preview, onPlay, onMessage, marks, initialSelection = null, positionKey, sample = false, bookZoom }) {
  const look = useContext(BoardLook)
  const [selected, select] = useState(initialSelection)
  const [promotion, promote] = useState(null)
  const [drag, setDrag] = useState(null)
  const [draft, setDraft] = useState(null)
  const [focus, setFocus] = useState(52)
  const pointer = useRef(null)
  // Previously every position keyed the entire board. Reset the interaction
  // state in place instead, so replaying moves keeps one WebGL context alive.
  const [position, setPosition] = useState(positionKey)
  if (position !== positionKey) {
    setPosition(positionKey)
    select(initialSelection)
    setDraft(null)
    setDrag(null)
    promote(null)
  }
  useEffect(() => { pointer.current = null }, [positionKey])
  const squares = boardSquares(orientation)
  const targets = useMemo(() => legalTargets(game, game && selected), [game, selected])
  const check = game?.isCheck()
  const own = square => game && game.get(square)?.color === game.turn()
  const drawing = marks?.active
  function pieceAt(square) {
    if (game) return game.get(square)
    const symbol = diagram[square]
    return symbol && { color:symbol===symbol.toUpperCase() ? 'w' : 'b', type:symbol.toLowerCase() }
  }
  const men = look.view==='three' ? squares.map(sq => {
    const piece = pieceAt(sq)
    return piece && !(drag && sq === selected) ? piece.color + piece.type : '--'
  }).join('') : ''
  const canvas = useRef(null)
  const viewport = useRef(null)
  const camera = useBoardView(canvas, viewport, look, men, orientation==='black', { sample, drawing, bookZoom })
  const { zoom } = camera
  const plane = camera.view && { transform:camera.view.transform }

  function destination(rect, e, hit = false) {
    const { clientX:x, clientY:y } = e
    if (!camera.view) return squareAt(squares,rect,x,y)
    if (y >= rect.toolsTop) return null
    const floor = projectSquare(squares,rect,x,y,camera.view)
    if (!hit) return floor
    const piece = squares[camera.hit(rect,x,y)]
    // A protruding crown should never block a highlighted destination.
    if (targets.has(floor) && !targets.has(piece)) return floor
    return piece || floor
  }

  function cancel() {
    pointer.current = null
    camera.cancel()
    select(null)
    setDrag(null)
    setDraft(null)
    promote(null)
    onMessage?.('')
  }

  function play(san) {
    if (onPlay(san) !== false && look.moveSound) playMoveSound()
  }

  function place(to) {
    const matches = targets.get(to)
    select(null)
    if (matches?.length === 1) play(matches[0].san)
    else if (matches) promote(matches)
    else if (to && to !== selected) onMessage('이 칸으로는 이동할 수 없습니다.')
  }

  function press(e) {
    // A first finger may already be dragging a piece, drawing or orbiting.
    // The second finger takes over until release without committing that action.
    if (zoom.start(e)) {
      if (pointer.current) cancel()
      return
    }
    const right = marks && e.button === 2
    if ((!right && e.button !== 0) || !e.isPrimary || pointer.current || e.target.closest('.view-tools')) return
    const rect = e.currentTarget.getBoundingClientRect()
    if (camera.controls && zoom.frame.scale > 1) {
      rect.toolsTop = e.currentTarget.querySelector('.view-tools').getBoundingClientRect().top
    }
    if (camera.turning && !right) {
      e.preventDefault()
      pointer.current = { id:e.pointerId, x:e.clientX, y:e.clientY, rect, camera:{pitch:camera.pitch,yaw:camera.yaw} }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    const ink = drawing || right ? marks.colorFor(e) : null
    const square = camera.view ? destination(rect,e,!ink) : e.target.closest('[data-square]')?.dataset.square
    if (!square || (!ink && (!onPlay || (!selected && !own(square))))) return
    e.preventDefault()
    onMessage('')
    const from = !ink && own(square) ? square : null
    const grid = !camera.view && look.view !== 'flat'
      ? e.currentTarget.querySelector('.board-plane').getBoundingClientRect() : rect
    pointer.current = {
      id: e.pointerId, square, from, ink, toggle: selected === square, moving: false, grid,
      x: e.clientX, y: e.clientY, rect,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (ink) {
      select(null)
      setDraft({ move: square + square, color: ink })
    } else if (from) select(from)
  }

  function move(e) {
    zoom.move(e)
    const p = pointer.current
    if (!p || p.id !== e.pointerId) return
    if (p.camera) return camera.move(p,e)
    if (p.ink) {
      const to = destination(p.grid,e)
      if (p.over !== to) {
        p.over = to
        setDraft(to ? { move: p.square + to, color: p.ink } : null)
      }
      return
    }
    if (!p.from) return
    if (!p.moving && Math.hypot(e.clientX - p.x, e.clientY - p.y) < (e.pointerType === 'touch' ? 7 : 4)) return
    p.moving = true
    // The piece follows the pointer even between squares, without re-rendering the board.
    e.currentTarget.style.setProperty('--drag-x', e.clientX - p.rect.left + 'px')
    e.currentTarget.style.setProperty('--drag-y', e.clientY - p.rect.top + 'px')
    const over = destination(p.grid,e)
    if (p.over !== over) {
      p.over = over
      setDrag({ over })
    }
  }

  function release(e) {
    zoom.end(e)
    const p = pointer.current
    if (!p || p.id !== e.pointerId) return
    pointer.current = null
    if (p.camera) return camera.finish(p,e)
    setDrag(null)
    const to = camera.view && !p.ink && !p.moving && Math.hypot(p.x-e.clientX,p.y-e.clientY)<7
      ? p.square : destination(p.grid,e)
    if (p.ink) {
      setDraft(null)
      if (to) marks.draw(p.square + to, p.ink)
    } else if (!p.from) {
      if (to === p.square) place(to)
    } else if (to !== p.from) place(to)
    else if (p.toggle && !p.moving) select(null)
  }

  function lost(e) {
    zoom.end(e)
    if (pointer.current?.id === e.pointerId) cancel()
  }

  function keyboard(e) {
    if (e.target.closest('.view-tools')) return
    if (e.key === 'Escape') {
      if (pointer.current) e.stopPropagation()
      return cancel()
    }
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key]
    if (!delta) return
    e.preventDefault()
    e.stopPropagation()
    const next = focus + delta
    if (!squares[next] || (Math.abs(delta) === 1 && (focus >> 3) !== (next >> 3))) return
    e.currentTarget.querySelector('[data-square="' + squares[next] + '"]').focus()
  }

  return <>
    <div {...boardProps(look)} ref={viewport} className={drawing || draft ? 'board drawing' : 'board'}
      data-view={camera.view ? 'three' : look.view==='flat' ? 'flat' : 'relief'} data-turning={camera.turning || undefined}
      role="group" aria-label="체스판" onPointerDown={press} onPointerMove={move}
      onPointerUp={release} onPointerCancel={lost} onLostPointerCapture={lost} onKeyDown={keyboard}
      onContextMenu={e => { e.preventDefault(); if (!marks && onMessage) cancel() }}>
      <div className="board-plane" style={plane || undefined} inert={!onPlay && !marks}>
      {squares.map((sq, i) => {
        const piece = pieceAt(sq)
        const target = targets.get(sq)?.[0]
        const capture = target && (target.isCapture() || target.isEnPassant())
        const active = sq === selected
        const name = piece ? (piece.color === 'w' ? '백 ' : '흑 ') + labels[piece.type] : '빈 칸'
        const classes = [
          'square', (i % 8 + Math.floor(i / 8)) % 2 ? 'dark' : 'light',
          game && piece?.color === game.turn() && 'own', active && 'picked', active && drag && 'ghost',
          (sq === last?.from || sq === last?.to) && 'recent',
          check && piece?.type === 'k' && piece.color === game.turn() && 'check',
          target && (capture ? 'capture' : 'legal'), drag?.over === sq && 'over',
        ].filter(Boolean).join(' ')
        return <button type="button" key={sq} data-square={sq} className={classes}
          aria-label={sq + ' ' + name + (capture ? ' 잡기' : target ? ' 이동 가능' : '')}
          aria-pressed={active} tabIndex={i === focus ? 0 : -1} onFocus={() => setFocus(i)}
          onClick={e => {
            // Pointer gestures are already handled above. Keyboard and assistive clicks have no tap count.
            if (e.detail !== 0) return
            if (drawing) return marks.draw(sq + sq, marks.colorFor(e))
            if (!onPlay) return
            onMessage('')
            if (own(sq)) select(active ? null : sq)
            else if (selected) place(sq)
          }}>
          {piece && !camera.view && <Piece {...piece} />}
          {i % 8 === 0 && <span className="rank" aria-hidden="true">{sq[1]}</span>}
          {i >= 56 && <span className="file" aria-hidden="true">{sq[0]}</span>}
        </button>
      })}
      </div>
      {camera.wanted && <canvas ref={canvas} hidden={camera.failed} className="board-scene" aria-hidden="true" />}
      {drag && selected && <div className="held"><Piece {...game.get(selected)} /></div>}
      <div className="board-ink" style={plane || undefined}>
      {preview && !selected && <Arrow squares={squares} move={preview} />}
      {marks?.shapes.map(({ move, color }) => move !== draft?.move &&
        <Arrow key={move} squares={squares} move={move} color={color} />)}
      {draft && <Arrow squares={squares} {...draft} />}
      </div>
      {camera.controls && <div className="view-tools" data-magnified={zoom.frame.scale > 1 || undefined}>
        <button type="button" aria-pressed={camera.turning} onClick={() => { cancel(); camera.toggle() }}>
          {camera.turning ? <Hand size={15} /> : <Orbit size={15} />}
          {camera.turning ? (onPlay?'수 두기':'회전 완료') : '판 돌리기'}
        </button>
        {zoom.frame.scale === 1 ? <span>{camera.pitch}°</span> :
          <button type="button" className="zoom-reset" aria-label="체스판 배율 초기화" title="배율을 100%로 복원"
            onClick={zoom.reset}>{Math.round(zoom.frame.scale * 100)}%</button>}
        <button type="button" aria-label="시점 복귀" title="시점 복귀" onClick={camera.reset}><RotateCcw size={15} /></button>
      </div>}
      {camera.failed && <span className="view-fallback" role="status">3D를 사용할 수 없어 2.5D로 표시해요.</span>}
    </div>
    {promotion && <Promotion moves={promotion} cancel={cancel} play={play} />}
  </>
}
