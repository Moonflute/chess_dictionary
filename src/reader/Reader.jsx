import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, ChessKnight, ChevronRight, NotebookPen, NotebookText, PanelRightClose } from 'lucide-react'
import { Modal, Tool } from './controls'
import { DriveButton } from './DriveSettings'
import { boardAt, entriesFor, lineOf, locationOf, moveBoard, numberedMove, replayBoard, titleOf, valueOf } from './study'
import PdfPane from './PdfPane'
import StudyBoard from './StudyBoard'
import DiagramScan from './DiagramScan'
import { Playback } from './BookMoves'
import { keepPreview } from './notation'
import { trackReading } from '../learning/records'
import { CreateCard } from '../learning/Review'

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
    {rows.map(({ page, memo, mark, notes, board, ink, quiz }) => <div key={page} className="record-row">
      <button onClick={() => jump(page)}>
        <b>{mark && <Bookmark size={15} fill="currentColor" />} {page}쪽</b>
        {ink && <span>필기 {ink}개</span>}{quiz && <span>문제 {quiz}개</span>}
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
  try {
    const stored = Number(localStorage.getItem('reader-ratio-' + vertical))
    return stored >= 25 && stored <= 75 ? stored : defaultRatio(vertical)
  }
  catch { return defaultRatio(vertical) }
}
function Panels({ pdf, board, vertical, view, saveView }) {
  const [draft, resize] = useState(null)
  const panel = useRef(null)
  const ratio = draft ?? view.ratio
  const folded = view.folded
  function adjust(value, dragging = false) {
    const next = Math.min(75, Math.max(25, Math.round(value)))
    if (dragging) return resize(next)
    resize(null)
    saveView({ ratio: next })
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
          adjust(100 * (vertical ? (r.bottom - e.clientY) / r.height : (r.right - e.clientX) / r.width), true)
        }} onLostPointerCapture={() => { if (draft !== null) adjust(draft) }} onDoubleClick={() => adjust(defaultRatio(vertical))}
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
  const [vertical, setVertical] = useState(() => matchMedia(mobileQuery).matches)
  const [full, setFull] = useState(false)
  const [playback, setPlayback] = useState(null)
  const preview = playback?.page===page ? playback : null
  const [autoDetect, setAutoDetect] = useState(() => {
    try { return localStorage.getItem('chess-auto-detect') !== 'off' }
    catch { return true }
  })
  function changeDetection(enabled) {
    setAutoDetect(enabled)
    try { localStorage.setItem('chess-auto-detect',enabled ? 'on' : 'off') }
    catch { /* The preference still applies to this session. */ }
  }
  const [notice, report] = useState('')
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => report(''), 2200)
    return () => clearTimeout(id)
  }, [notice])
  const viewKey = vertical ? 'view:vertical' : 'view:wide'
  const view = valueOf(book, viewKey) || { zoom: 1, ratio: readRatio(vertical) }
  const folded = !preview && view.folded
  const saveView = patch => update({ [viewKey]: { ...view, ...patch } })
  useEffect(() => trackReading(shelf, id, page), [shelf, id, page])
  useEffect(() => {
    const query = matchMedia(mobileQuery)
    const change = () => setVertical(query.matches)
    const sync = () => setFull(!!document.fullscreenElement)
    const escape = e => {
      if (e.key === 'Escape' && !document.fullscreenElement && !document.querySelector('dialog[open]')) setFull(false)
    }
    query.addEventListener('change', change)
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('keydown', escape)
    return () => {
      query.removeEventListener('change', change)
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('keydown', escape)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
  }, [])
  function fullscreen() {
    setFull(!full)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    else if (!full) document.documentElement.requestFullscreen?.().catch(() => {})
  }
  const [modal, setModal] = useState('')
  const close = () => setModal('')
  const update = changes => shelf.change(id, changes)
  const go = (next, offset) => {
    if (next!==page) setPlayback(null)
    shelf.go(id, next, offset)
  }
  function keep() {
    const board = moveBoard(boardAt(book,page),{ type:'branch',line:keepPreview(preview) })
    update({ ['board:'+page]:{ ...board,orientation:preview.point.line.orientation || 'white' },
      [viewKey]:{ ...view,folded:false } })
    setPlayback(null)
  }
  const updateBoard = useCallback(board => shelf.change(id, { ['board:' + page]: board }), [shelf, id, page])
  const mark = 'mark:' + page
  const marked = !!valueOf(book, mark)
  return <div className={'reader' + (full ? ' immersive' : '')}>
    <div className="reader-heading">
      <Tool icon={ArrowLeft} label="서재로 돌아가기" onClick={exit}><span>서재</span></Tool>
      <h1>{titleOf(book)}</h1>
      <DriveButton shelf={shelf} onClick={showDrive} compact />
      <Tool icon={Bookmark} label="북마크" aria-pressed={marked} onClick={() => update({ [mark]: !marked })} />
      <Tool icon={NotebookPen} label="메모" aria-pressed={!!valueOf(book, 'memo:' + page)}
        onClick={() => { setPlayback(null); setModal('memo') }}><span>메모</span></Tool>
      <Tool icon={NotebookText} label="학습 기록" onClick={() => { setPlayback(null); setModal('notes') }}><span>학습 기록</span></Tool>
      <Tool icon={folded ? ChessKnight : PanelRightClose} label={folded ? '체스판 펼치기' : '체스판 접기'}
        onClick={() => { setPlayback(null); saveView({ folded: !folded }) }}><span>{folded ? '체스판 펼치기' : '체스판 접기'}</span></Tool>
    </div>
    <Panels vertical={vertical} view={{ ...view,folded }} saveView={saveView}
      pdf={<PdfPane file={file} book={book} navigate={go} update={update} full={full} fullscreen={fullscreen}
        view={view} viewKey={viewKey} saveView={saveView} autoDetect={autoDetect}
        preview={preview} setPreview={setPlayback}
        scan={(doc, page, regions, index) => { setPlayback(null); setModal({ doc, page, regions, index }) }} />}
      board={preview ? <Playback preview={preview} setPreview={setPlayback} close={()=>setPlayback(null)} keep={keep} />
        : <StudyBoard key={page} board={boardAt(book, page)} update={updateBoard}
        onQuiz={line => setModal({ line, page })} />} />
    {modal.doc && <DiagramScan {...modal} book={book} close={close} autoDetect={autoDetect} changeDetection={changeDetection}
      forget={key => {
        if (!window.confirm('이 판의 저장 배치와 보정을 지울까요? 현재 체스판과 기보는 그대로 남아요.')) return
        update({ [key]:null })
        close()
      }} apply={(fen, orientation, changes) => {
        update({ ...changes, ['board:' + modal.page]: { ...moveBoard(boardAt(book, modal.page), { type: 'edit', fen }), orientation },
          [viewKey]: { ...view, folded: false } })
        report('배치와 차례를 저장했어요. 수정한 기물은 이 책에서 기억해요.')
        close()
      }} />}
    {modal.line && <CreateCard board={modal.line} close={close} save={card => {
      update({ ['quiz:' + modal.page + ':' + crypto.randomUUID()]: card })
      report('연습 탭의 내 문제에 저장했어요.')
      close()
    }} />}
    {modal === 'memo' && <Notes book={book} update={update} close={close} />}
    {modal === 'notes' && <Notebook book={book} update={update} go={go} close={close} />}
    {notice && <div className="study-notice" role="status">{notice}</div>}
  </div>
}
