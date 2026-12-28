import { useState } from 'react'
import { DEFAULT_POSITION } from 'chess.js'
import { defaultPieces } from 'react-chessboard'
import { Check, Eraser, Settings2, X } from 'lucide-react'
import { boardSquares } from '../boardMoves'
import { checkSetup, piecesAt, setupFen } from './study'
import { Modal, Tool } from './controls'

const names = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' }
const name = symbol => symbol ? (symbol === symbol.toUpperCase() ? '백 ' : '흑 ') + names[symbol.toLowerCase()] : '빈 칸'
function Shape({ symbol }) {
  const Piece = defaultPieces[(symbol === symbol.toUpperCase() ? 'w' : 'b') + symbol.toUpperCase()]
  return <span className="piece"><Piece /></span>
}

export default function Setup({ fen, orientation, apply, close, unsure = [] }) {
  const [input, update] = useState(fen)
  const [selected, select] = useState('K')
  const [advanced, toggle] = useState(false)
  const [error, report] = useState('')
  const [, turn = 'w', castle = '-'] = input.split(' ')
  const pieces = piecesAtLoose(input)
  const rights = castle.replace('-', '')
  function set(value) { update(value); report('') }
  function put(square) {
    // Keep one king per side while moving it with a single tap.
    const symbol = pieces[square] === selected ? '' : selected
    if (symbol === 'k' || symbol === 'K') {
      for (const pos in pieces) if (pieces[pos] === symbol) delete pieces[pos]
    }
    pieces[square] = symbol
    set(setupFen(pieces, turn, ''))
  }
  function submit() {
    try { apply(checkSetup(input)) }
    catch (e) { report(e.message) }
  }
  return <section className="study-board setup">
    <div className="board-toolbar">
      <Tool label="편집 취소" icon={X} onClick={close} />
      <button onClick={() => set(setupFen({}, 'w', ''))}>비우기</button>
      <button onClick={() => set(DEFAULT_POSITION)}>시작 배치</button>
      <button className="active" onClick={submit}><Check size={16} />적용</button>
    </div>
    <div className="board-size">
      <div className="board" role="group" aria-label="기물 배치">
        {boardSquares(orientation).map((s, i) => <button key={s} className={'square ' + ((i + Math.floor(i / 8)) % 2 ? 'dark' : 'light')}
          data-uncertain={unsure.includes(s) || undefined} aria-label={s + ' ' + name(pieces[s])} onClick={() => put(s)}>
          {pieces[s] && <Shape symbol={pieces[s]} />}
          {i % 8 === 0 && <span className="rank">{s[1]}</span>}
          {i >= 56 && <span className="file">{s[0]}</span>}
        </button>)}
      </div>
      {error && <button className="floating-message" role="alert" onClick={() => report('')}>{error}</button>}
    </div>
    <div className="palette">
      {'KQRBNPkqrbnp'.split('').map(s => <button key={s} aria-pressed={selected === s} aria-label={name(s)}
        onClick={() => select(s)}><Shape symbol={s} /></button>)}
      <Tool label="기물 지우기" icon={Eraser} aria-pressed={!selected} onClick={() => select('')} />
    </div>
    <div className="setup-bottom">
      {['w', 'b'].map(t => <button key={t} aria-pressed={turn === t}
        onClick={() => set(setupFen(pieces, t, rights))}>{t === 'w' ? '백' : '흑'} 차례</button>)}
      <button onClick={() => toggle(true)}><Settings2 size={16} />FEN · 캐슬링</button>
    </div>
    {advanced && <Modal title="FEN · 캐슬링" close={() => toggle(false)}>
      <label>포지션 FEN<textarea rows={3} value={input} onChange={e => update(e.target.value)} /></label>
      <p>기물을 옮기면 캐슬링 권한이 초기화됩니다. 배치를 마친 뒤 설정하세요.</p>
      <div className="castling">
        {['K', 'Q', 'k', 'q'].map((c, i) => <label key={c}><input type="checkbox" checked={rights.includes(c)}
          onChange={() => set(setupFen(pieces, turn, [...'KQkq'].filter(f => f === c ? !rights.includes(f) : rights.includes(f)).join('')))} />
          {i < 2 ? '백 ' : '흑 '}{i % 2 ? '퀸사이드' : '킹사이드'}</label>)}
      </div>
      <button className="forest-btn wide" onClick={() => {
        try { set(checkSetup(input)); toggle(false) }
        catch (e) { report(e.message) }
      }}>배치 확인</button>
      {error && <p role="alert">{error}</p>}
    </Modal>}
  </section>
}

// During editing a side may temporarily have no king.
function piecesAtLoose(fen) {
  try { return piecesAt(fen) }
  catch {
    const list = fen.split(' ')[0].replaceAll('/', '').replace(/[1-8]/g, n => '.'.repeat(Number(n)))
    return Object.fromEntries(boardSquares('white').map((s, i) => [s, /[prnbqk]/i.test(list[i] || '') ? list[i] : '']))
  }
}
