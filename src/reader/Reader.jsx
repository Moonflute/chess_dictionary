import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, ChessKnight, ChevronRight, NotebookPen, NotebookText, PanelBottomClose,
  PanelLeftClose, PanelRightClose, PanelTopClose, PanelsTopLeft, Power } from 'lucide-react'
import { Modal, Tool } from './controls'
import { normalZoom } from '../themes/projection'
import { DriveButton } from './DriveSettings'
import { boardAt, entriesFor, lineOf, locationOf, moveBoard, numberedMove, replayBoard, titleOf, valueOf } from './study'
import PdfPane from './PdfPane'
import StudyBoard from './StudyBoard'
import DiagramScan from './DiagramScan'
import { Playback } from './BookMoves'
import { keepPreview, turnPreview } from './notation'
import { trackReading } from '../learning/records'
import { resumeCorrections } from '../bank/store'
import { CreateCard } from '../learning/Review'
import { boardPositions, readerLayout, resizeBoard, validRatio } from './layout'

function Notes({ book, update, close }) {
  const { page } = locationOf(book)
  const line = lineOf(boardAt(book, page))
  const key = 'note:' + page + ':' + (line.diagram ? line.fen : replayBoard(line).fen())
  const label = line.diagram ? '설명용 판' : line.cursor ? numberedMove(line.fen, line.moves[line.cursor - 1], line.cursor - 1) : '시작 위치'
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
        <strong>{line.diagram ? '설명용 판' : line.cursor ? numberedMove(line.fen, line.moves[line.cursor - 1], line.cursor - 1) : '시작 위치'}</strong>
        <span>{text}</span>
      </button>)}
    </div>)}
  </Modal>
}

const mobileQuery = '(max-width: 760px) and (orientation: portrait), (max-width: 540px)'
function defaultRatio(portrait) {
  if (!portrait) return 43
  return innerHeight < 720 ? 60 : 54
}
function readRatio(portrait) {
  try {
    const stored = Number(localStorage.getItem('reader-ratio-' + portrait))
    return validRatio(stored) ? stored : defaultRatio(portrait)
  }
  catch { return defaultRatio(portrait) }
}

const sides = { top:'위', bottom:'아래', left:'왼쪽', right:'오른쪽' }
const foldIcons = { top:PanelTopClose, bottom:PanelBottomClose, left:PanelLeftClose, right:PanelRightClose }

function LayoutPicker({ position, enabled, choose, toggle, close }) {
  return <Modal className="layout-picker" title="화면 배치" close={close}>
    <h3>체스판 위치</h3>
    <div className="position-options">
      {boardPositions.map(side => <button key={side} aria-label={'체스판 ' + sides[side]}
        aria-pressed={enabled && side === position} onClick={() => choose(side)}>
        <span className={'position-sample ' + side} aria-hidden="true">
          <i /><b><ChessKnight size={15} /></b>
        </span>
        {sides[side]}
      </button>)}
    </div>
    <p>이 책의 배치는 휴대폰 세로 화면과 넓은 화면에서 따로 기억해요.</p>
    <button className="board-power" onClick={toggle}>
      <Power size={18} />{enabled ? '체스판 끄기' : '체스판 켜기'}
    </button>
    <p>{enabled ? '끄면 책만 보이고 판 인식과 기보 연결도 멈춰요.' : '위치를 선택해도 체스판이 다시 켜져요.'}</p>
  </Modal>
}

// Keep the camera while page-specific study boards remount, without
// putting transient pan/zoom gestures in the book or re-rendering the PDF.
function BookBoard({ preview, page, board, update, onQuiz, setPlayback, keep }) {
  const bookZoom = useState(normalZoom)
  return preview
    ? <Playback board={board} update={update} preview={preview} setPreview={setPlayback}
      close={()=>setPlayback(null)} keep={keep} bookZoom={bookZoom} />
    : <StudyBoard key={page} board={board} update={update} onQuiz={onQuiz} allowDiagram bookZoom={bookZoom} />
}

function Panels({ pdf, board, layout, folded, saveView }) {
  const [draft, resize] = useState(null)
  const drag = useRef(null)
  const { vertical, first, ratioKey } = layout
  const ratio = draft ?? layout.ratio
  function adjust(value) {
    resize(null)
    saveView({ [ratioKey]: value })
  }
  return <div className={'reader-panels' + (vertical ? ' vertical' : '') + (first ? ' board-first' : '') + (folded ? ' folded' : '')}
    data-position={layout.position}
    style={{ '--ratio': ratio + '%' }}>
    {pdf}
    {!folded && <>
      <div className="reader-divider" role="separator" tabIndex={0} aria-label="체스판 크기" aria-valuenow={ratio}
        aria-valuemin={25} aria-valuemax={75} aria-orientation={vertical ? 'horizontal' : 'vertical'}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return
          const panel = e.currentTarget.parentElement
          const length = vertical ? panel.clientHeight : panel.clientWidth
          const size = vertical ? panel.lastElementChild.offsetHeight : panel.lastElementChild.offsetWidth
          drag.current = { start:vertical ? e.clientY : e.clientX, length, ratio:100*size/length }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={e => {
          if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
          const { start, length, ratio } = drag.current
          const delta = (vertical ? e.clientY : e.clientX) - start
          resize(resizeBoard(ratio, 100*delta/length, first))
        }}
        onLostPointerCapture={() => { drag.current=null; if (draft !== null) adjust(draft) }}
        onDoubleClick={() => adjust(ratioKey === 'ratio' ? defaultRatio(vertical) : 50)}
        onKeyDown={e => {
          const delta = (vertical ? { ArrowUp:-3, ArrowDown:3 } : { ArrowLeft:-3, ArrowRight:3 })[e.key]
          if (delta) { e.preventDefault(); adjust(resizeBoard(ratio,delta,first)) }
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
  const [portrait, setPortrait] = useState(() => matchMedia(mobileQuery).matches)
  const enabled = valueOf(book, 'boardEnabled') !== false
  const [full, setFull] = useState(false)
  const [playback, setPlayback] = useState(null)
  const preview = enabled && playback?.page===page ? playback : null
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
  const viewKey = portrait ? 'view:vertical' : 'view:wide'
  const view = valueOf(book, viewKey) || { zoom: 1, ratio: readRatio(portrait) }
  const layout = readerLayout(view,portrait)
  const folded = !enabled || (!preview && view.folded)
  const boardAction = !enabled ? '체스판 켜기' : folded ? '체스판 펼치기' : '체스판 접기'
  const saveView = patch => update({ [viewKey]: { ...view, ...patch } })
  useEffect(() => trackReading(shelf, id, page), [shelf, id, page])
  useEffect(() => resumeCorrections(shelf,id), [shelf,id])
  useEffect(() => {
    const query = matchMedia(mobileQuery)
    const change = () => setPortrait(query.matches)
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
  function showBoard(position = layout.position) {
    update({ ...(!enabled && { boardEnabled:true }), [viewKey]:{ ...view, position, folded:false } })
    close()
  }
  function toggleBoard() {
    if (!enabled) return showBoard()
    setPlayback(null)
    update({ boardEnabled:false })
    close()
  }
  const go = (next, offset) => {
    if (next!==page) setPlayback(turnPreview(preview,next))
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
      <h1 title={titleOf(book)}>{titleOf(book)}</h1>
      <DriveButton shelf={shelf} onClick={showDrive} compact />
      <Tool icon={Bookmark} label="북마크" aria-pressed={marked} onClick={() => update({ [mark]: !marked })} />
      <Tool icon={NotebookPen} label="메모" aria-pressed={!!valueOf(book, 'memo:' + page)}
        onClick={() => { setPlayback(null); setModal('memo') }}><span>메모</span></Tool>
      <Tool icon={NotebookText} label="학습 기록" onClick={() => { setPlayback(null); setModal('notes') }}><span>학습 기록</span></Tool>
      <Tool icon={folded ? ChessKnight : foldIcons[layout.position]} label={boardAction}
        onClick={() => {
          if (!enabled) return showBoard()
          setPlayback(null)
          saveView({ folded: !folded })
        }}><span>{boardAction}</span></Tool>
      <Tool icon={PanelsTopLeft} label="화면 배치" aria-haspopup="dialog" data-layout=""
        onClick={() => setModal('layout')}>배치</Tool>
    </div>
    <Panels layout={layout} folded={folded} saveView={saveView}
      pdf={<PdfPane key={reader.attempt || 0} file={file} book={book} navigate={go} update={update} full={full} fullscreen={fullscreen}
        retryOnline={signal => shelf.retryOnline(signal)}
        cache={file.online ? file.pageCache : file.size >= 8 * 1024 * 1024 && !book.sample ? shelf.storage.pageCache : null}
        view={view} viewKey={viewKey} saveView={saveView} autoDetect={autoDetect && enabled} boardEnabled={enabled}
        preview={preview} setPreview={setPlayback}
        scan={(doc, page, regions, index) => { setPlayback(null); setModal({ doc, page, regions, index }) }} />}
      board={<BookBoard key={id} preview={preview} setPlayback={setPlayback} keep={keep}
        page={page} board={boardAt(book,page)} update={updateBoard} onQuiz={line => setModal({ line, page })} />} />
    {modal === 'layout' && <LayoutPicker position={layout.position} enabled={enabled}
      choose={showBoard} toggle={toggleBoard} close={close} />}
    {enabled && modal.doc && <DiagramScan {...modal} book={book} problemLog={shelf.state.problemLog.fields}
      close={close} autoDetect={autoDetect} changeDetection={changeDetection}
      forget={key => {
        if (!window.confirm('이 판의 저장 배치와 보정을 지울까요? 현재 체스판과 기보는 그대로 남아요.')) return
        update({ [key]:null })
        close()
      }} apply={(fen, orientation, changes, samples) => {
        const board = moveBoard(boardAt(book, modal.page), { type: 'edit', fen })
        update({ ...changes, ['board:' + modal.page]: { ...board, orientation },
          [viewKey]: { ...view, folded: false } })
        report((board.diagram ? '설명용 판을 저장했어요.' : '배치와 차례를 저장했어요.') +
          (samples ? ' · 이 판에서 ' + samples + '칸의 모양을 기억해요.' : ''))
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
