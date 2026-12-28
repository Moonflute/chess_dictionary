import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, ChessKnight, ChevronRight, NotebookPen, NotebookText, PanelRightClose } from 'lucide-react'
import { Modal, Tool } from './controls'
import { DriveButton } from './DriveSettings'
import { boardAt, entriesFor, lineOf, locationOf, moveBoard, numberedMove, replayBoard, titleOf, valueOf } from './study'
import PdfPane from './PdfPane'
import StudyBoard from './StudyBoard'
import './reader.css'

function Notes({ book, update, close }) {
  const { page } = locationOf(book)
  const line = lineOf(boardAt(book, page))
  const key = 'note:' + page + ':' + replayBoard(line).fen()
  const label = line.cursor ? numberedMove(line.fen, line.moves[line.cursor - 1], line.cursor - 1) : '시작 위치'
  return <Modal title={page + '쪽 메모'} close={close}>
    <label>페이지 메모
      <textarea rows={5} placeholder="이 페이지에서 배운 점을 적어 보세요." value={valueOf(book, 'memo:' + page) || ''}
        onChange={e => update({ ['memo:' + page]: e.target.value })} />
    </label>
    <label>현재 포지션 메모 · {label}
      <textarea rows={4} placeholder="이 위치에서 생각한 다른 수나 계획을 기록하세요." value={valueOf(book, key)?.text || ''}
        onChange={e => update({ [key]: e.target.value ? { text: e.target.value, line } : null })} />
    </label>
    <p>자동으로 저장됩니다. 학습 기록에서 메모를 누르면 이 위치로 돌아옵니다.</p>
    <button className="forest-btn wide" onClick={close}>완료</button>
  </Modal>
}

function Notebook({ book, go, update, close }) {
  const rows = entriesFor(book)
  function jump(page, line) {
    go(page, 0)
    if (line) update({ ['board:' + page]: moveBoard(boardAt(book, page), { type: 'note', line }) })
    close()
  }
  return <Modal title="학습 기록" close={close}>
    {!rows.length && <p>북마크를 추가하거나 체스판에서 수를 두고 메모를 남기면 이곳에 모입니다.</p>}
    {rows.map(({ page, memo, mark, notes, board }) => <div key={page} className="record-row">
      <button onClick={() => jump(page)}>
        <b>{mark && <Bookmark size={15} fill="currentColor" />} {page}쪽</b>
        {board?.base && <span>기준 저장됨</span>}<ChevronRight size={17} />
        {memo && <p>{memo}</p>}
        {board && <small>{board.moves.map((m, i) => numberedMove(board.fen, m, i)).join(' ') || '편집한 위치'}</small>}
      </button>
      {notes.map(({ text, line }, i) => <button key={i} onClick={() => jump(page, line)}>
        <strong>{line.cursor ? numberedMove(line.fen, line.moves[line.cursor - 1], line.cursor - 1) : '시작 위치'}</strong>
        <span>{text}</span>
      </button>)}
    </div>)}
  </Modal>
}

const mobileQuery = '(max-width: 760px) and (orientation: portrait), (max-width: 540px)'
function defaultRatio(vertical) {
  if (!vertical) return 43
  return innerHeight < 720 ? 60 : 54
}
function readRatio(vertical) {
  try { return Number(localStorage.getItem('reader-ratio-' + vertical)) || defaultRatio(vertical) }
  catch { return defaultRatio(vertical) }
}
function Panels({ pdf, board, folded }) {
  const [vertical, setVertical] = useState(() => matchMedia(mobileQuery).matches)
  const [ratios, setRatios] = useState(() => ({ true: readRatio(true), false: readRatio(false) }))
  const panel = useRef(null)
  const ratio = ratios[vertical]
  useEffect(() => {
    const query = matchMedia(mobileQuery)
    const change = () => setVertical(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  function adjust(value) {
    const next = Math.min(75, Math.max(25, Math.round(value)))
    setRatios({ ...ratios, [vertical]: next })
    try { localStorage.setItem('reader-ratio-' + vertical, next) } catch { /* In-memory sizing is fine. */ }
  }
  return <div ref={panel} className={'reader-panels' + (vertical ? ' vertical' : '') + (folded ? ' folded' : '')}
    style={{ '--ratio': ratio + '%' }}>
    {pdf}
    {!folded && <>
      <div className="reader-divider" role="separator" tabIndex={0} aria-label="체스판 크기" aria-valuenow={ratio}
        aria-valuemin={25} aria-valuemax={75} aria-orientation={vertical ? 'horizontal' : 'vertical'}
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const r = panel.current.getBoundingClientRect()
          adjust(100 * (vertical ? (r.bottom - e.clientY) / r.height : (r.right - e.clientX) / r.width))
        }} onDoubleClick={() => adjust(defaultRatio(vertical))}
        onKeyDown={e => {
          const delta = { ArrowLeft: 3, ArrowUp: 3, ArrowRight: -3, ArrowDown: -3 }[e.key]
          if (delta) { e.preventDefault(); adjust(ratio + delta) }
        }}><i /></div>
      {board}
    </>}
  </div>
}

export default function Reader({ shelf, showDrive, exit }) {
  const { reader } = shelf.state
  const { id, file } = reader
  const book = shelf.find(id)
  const { page } = locationOf(book)
  const [folded, fold] = useState(false)
  const [modal, setModal] = useState('')
  const close = () => setModal('')
  const update = changes => shelf.change(id, changes)
  const go = (page, offset) => shelf.go(id, page, offset)
  const updateBoard = useCallback(board => shelf.change(id, { ['board:' + page]: board }), [shelf, id, page])
  const mark = 'mark:' + page
  const marked = !!valueOf(book, mark)
  return <div className="reader">
    <div className="reader-heading">
      <Tool icon={ArrowLeft} label="서재로 돌아가기" onClick={exit}><span>서재</span></Tool>
      <h1>{titleOf(book)}</h1>
      <DriveButton shelf={shelf} onClick={showDrive} compact />
      <Tool icon={Bookmark} label="북마크" aria-pressed={marked} onClick={() => update({ [mark]: !marked })} />
      <Tool icon={NotebookPen} label="메모" aria-pressed={!!valueOf(book, 'memo:' + page)}
        onClick={() => setModal('memo')}><span>메모</span></Tool>
      <Tool icon={NotebookText} label="학습 기록" onClick={() => setModal('notes')}><span>학습 기록</span></Tool>
      <Tool icon={folded ? ChessKnight : PanelRightClose} label={folded ? '체스판 펼치기' : '체스판 접기'}
        onClick={() => fold(!folded)}><span>{folded ? '체스판 펼치기' : '체스판 접기'}</span></Tool>
    </div>
    <Panels folded={folded} pdf={<PdfPane file={file} book={book} navigate={go} />}
      board={<StudyBoard key={page} board={boardAt(book, page)} update={updateBoard} />} />
    {modal === 'memo' && <Notes book={book} update={update} close={close} />}
    {modal === 'notes' && <Notebook book={book} update={update} go={go} close={close} />}
  </div>
}
