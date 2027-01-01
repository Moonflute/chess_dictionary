import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight, BookMarked, BookOpen, Bookmark, ChevronDown, Cloud, Download, Ellipsis, FilePlus2, HardDrive, Trash2,
  LayoutGrid, LibraryBig, List, Plus, Puzzle, Search, X, ChessBishop, ChessKnight, ChessRook, ChessKing,
} from 'lucide-react'
import ImportBook from '../bank/ImportBook'
import { Modal, Tool } from './controls'
import { DriveImport, OpenLinkedPdf } from './DriveImport'
import BulkImport from './BulkImport'
import DeviceCopies from './DeviceCopies'
import { fileSize, pendingDownloads } from './bulk'
import { entriesFor, lastRead, locationOf, titleOf, valueOf } from './study'
import { groupBooks, seriesOf, seriesTitle, validSeries } from './organization'
import Series, { SeriesName } from './Series'

const icons = { B: ChessBishop, N: ChessKnight, R: ChessRook, K: ChessKing }
const statuses = { planned: '읽을 예정', reading: '읽는 중', done: '완독' }
const metadata = book => valueOf(book,'bookmeta') || { tags: '', status: lastRead(book) ? 'reading' : 'planned' }
function LinkedCover({ book }) {
  const seed = [...book.fileId].reduce((n, char) => n + char.charCodeAt(0), 0)
  const Piece = Object.values(icons)[seed % 4]
  return <div className="book-cover linked-volume" data-tone={seed % 5} aria-hidden="true">
    <span><Cloud size={18} /></span>
    <strong>{titleOf(book)}</strong>
    <i><Piece size={48} strokeWidth={1.2} /></i>
  </div>
}

function Cover({ book }) {
  if (book.linked) return <LinkedCover book={book} />
  if (!book.sample) return <div className="book-cover personal">
    {book.cover ? <img src={book.cover} alt="" /> : <BookMarked size={52} />}
  </div>
  const Piece = icons[book.piece]
  return <div className={'book-cover volume ' + book.id} aria-hidden="true">
    <small>CHESS STUDY <i /> {book.subject}</small>
    <strong>{book.name}</strong>
    <em>{book.english}</em>
    <div className="book-art">
      <div className="arch" />
      <div className="checks" />
      <Piece strokeWidth={1.15} />
    </div>
  </div>
}

function BookOptions({ book, shelf, close, manage, convert }) {
  const [title, rename] = useState(titleOf(book))
  const [meta, change] = useState(() => metadata(book))
  const [series, setSeries] = useState(() => seriesOf(book))
  const hidden = valueOf(book, 'hidden')
  const modify = changes => { shelf.organize([[book, changes]]); close() }
  const save = () => {
    const next = { name: series.name.trim(), volume: series.name.trim() ? series.volume : 0 }
    const changes = {}
    if (title.trim() !== titleOf(book)) changes.title = title.trim() === book.name ? '' : title.trim()
    if (next.name !== seriesOf(book).name || next.volume !== seriesOf(book).volume) changes.series = next
    if (!book.linked && (meta.status !== metadata(book).status || meta.tags !== metadata(book).tags)) changes.bookmeta = meta
    if (Object.keys(changes).length) modify(changes)
    else close()
  }
  function download() {
    const { name, fields, count } = book
    const url = URL.createObjectURL(new Blob([JSON.stringify({ name, count, fields }, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.download = titleOf(book) + ' 학습 기록.json'
    link.href = url
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <Modal title="도서 관리" close={close}>
    {!!book.fileId && !book.sample && (!hidden || shelf.cached.has(book.id)) && <button className="bulk-entry" onClick={manage}>
      {shelf.cached.has(book.id) ? <><Trash2 size={19} /><span>이 기기에서 삭제<small>Drive 원본과 학습 기록은 유지</small></span></>
        : <><Download size={19} /><span>오프라인 저장<small>인터넷 없이도 이 기기에서 읽기</small></span></>}
    </button>}
    {!book.sample && !hidden && <button className="bulk-entry" aria-label="문제집으로 변환" onClick={convert}>
      <Puzzle size={19} /><span>문제집으로 변환<small>체스판과 해답을 문제은행에 등록</small></span>
    </button>}
    <label>표시 제목<input value={title} onChange={e => rename(e.target.value)} /></label>
    <div className="original-title"><span>원래 제목 · {book.name}</span>
      <button disabled={title === book.name} onClick={() => rename(book.name)}>원래대로</button>
    </div>
    <p>서재에서만 이름이 바뀌고 원본 파일명은 유지돼요.</p>
    <div className="series-fields">
      <SeriesName value={series.name} groups={groupBooks(shelf.library())}
        change={name => setSeries({ ...series, name })} />
      <label>권 번호<input type="number" inputMode="numeric" min="1" max="9999" placeholder="선택"
        disabled={!series.name.trim()} value={series.volume || ''}
        onChange={event => setSeries({ ...series, volume: Number(event.target.value) })} /></label>
    </div>
    {!book.linked && <>
      <p>{book.sample ? '예제 도서' : book.fileId ? 'Google Drive' : '이 기기'} · {book.count}쪽 · 학습 기록 {entriesFor(book).length}쪽</p>
      <label>독서 상태<select value={meta.status} onChange={e => change({ ...meta, status: e.target.value })}>
        {Object.entries(statuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>태그<input value={meta.tags} placeholder="전술, 중반, 복습" onChange={e => change({ ...meta, tags:e.target.value })} /></label>
    </>}
    <button className="forest-btn wide" disabled={!title.trim() || !validSeries(series)} onClick={save}>변경 저장</button>
    {!book.linked && <div className="modal-actions">
      <button className="quiet-btn" onClick={download}>학습 기록 내보내기</button>
      <button className="quiet-btn" onClick={() => modify({ hidden: !hidden })}>{hidden ? '서재로 복원' : '도서 숨기기'}</button>
    </div>}
    {book.linked ? <p>Drive에서 바로 읽을 수 있어요. 오프라인 저장은 선택 사항이에요.</p>
      : <p>숨긴 책은 ‘숨긴 도서’에서 복원할 수 있습니다. PDF와 학습 기록은 유지됩니다.</p>}
  </Modal>
}

function progress(book) {
  const page = locationOf(book).page
  return lastRead(book) ? Math.round(page / book.count * 100) : 0
}

export default function Library({ shelf, showDrive, showBank }) {
  const { busy, message, loading, needPdf, folderError, checkingFolders, folders, catalog, connected, connecting } = shelf.state
  useEffect(() => shelf.visitLibrary(), [shelf])
  const books = shelf.library()
  const [layout, setLayout] = useState(() => {
    try {
      const saved = localStorage.getItem('chess-shelf-layout')
      if (['list', 'series'].includes(saved)) return saved
    } catch { /* Use the default layout. */ }
    return 'grid'
  })
  function layoutTo(next) {
    setLayout(next)
    try { localStorage.setItem('chess-shelf-layout', next) } catch { /* Session only. */ }
  }
  const [importing, showImport] = useState(false)
  function openImport() {
    shelf.maintainConnection(true)
    showImport(true)
  }
  const [download, showDownloads] = useState(null)
  const [remove, showRemoval] = useState(null)
  const [workbook, convertBook] = useState(null)
  const [menu, showMenu] = useState(null)
  const [query, search] = useState('')
  const [filter, setFilter] = useState('all')
  const [drag, setDrag] = useState(false)
  const input = useRef(null)
  const visible = books.filter(book => !!valueOf(book, 'hidden') === (filter === 'hidden'))
    .sort((a, b) => Number(a.sample || 0) - Number(b.sample || 0) || lastRead(b) - lastRead(a))
  const recent = books.filter(book => !valueOf(book, 'hidden') && lastRead(book)).sort((a, b) => lastRead(b) - lastRead(a))[0]
  const filtered = visible.filter(book => {
    if (filter === 'offline' && !shelf.cached.has(book.id)) return false
    if (filter === 'personal' && book.sample) return false
    if (filter === 'sample' && !book.sample) return false
    if (statuses[filter] && filter !== metadata(book).status) return false
    if (filter === 'marks' && !entriesFor(book).some(row => row.mark)) return false
    return [titleOf(book),book.name,seriesOf(book).name,book.subject,metadata(book).tags].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  function add(files) {
    if (!files.length || busy) return
    setFilter('all')
    search('')
    shelf.add([...files])
  }
  const pick = () => input.current.click()
  function openBook(id) {
    // Fetch reader code alongside the local file lookup or Drive preflight.
    // The usual reader boundary still handles any module error.
    import('./Reader').catch(() => {})
    shelf.open(id)
  }
  const handling = busy || loading
  const arrivals = new Set(shelf.state.newBookIds)
  const copies = shelf.offlineRows()
  const pending = pendingDownloads(shelf.downloadRows(), filtered)
  function manageBook() {
    if (shelf.cached.has(menu.id)) showRemoval(menu.id)
    else showDownloads(new Set([menu.fileId]))
    showMenu(null)
  }
  const needAccess = folders.some(folder => !folder.picked) && !shelf.drive?.folderReader
  const featured = recent || books.find(book => !book.sample && !valueOf(book, 'hidden')) ||
    books.find(book => !valueOf(book, 'hidden'))
  function renderBook(book) {
    const cache = shelf.state.cacheBooks.get(book.id)
    const source = book.sample ? '예제' : shelf.cached.has(book.id) ? book.fileId ? '오프라인' : '기기 저장'
      : shelf.state.caching === book.id ? '캐시 중' : cache?.complete ? '캐시 완료' : cache ? '일부 캐시' : 'Drive'
    return <article key={book.id}>
      <button className="open-book" disabled={!!handling} onClick={() => openBook(book.id)} aria-label={titleOf(book) + ' 열기'}>
        <Cover book={book} />
        <div className="book-detail">
          <strong>{layout === 'series' && seriesOf(book).volume > 0 && <em>{seriesOf(book).volume}권</em>}
            {layout === 'series' ? seriesTitle(book) : titleOf(book)}</strong>
          {valueOf(book,'bookmeta') && <small className="book-meta">{statuses[metadata(book).status]} {metadata(book).tags}</small>}
          <div>
            {entriesFor(book).some(row => row.mark) && <Bookmark size={14} fill="currentColor" />}
            {arrivals.has(book.fileId) && <em>새 책</em>}
            {source} · {book.linked
              ? fileSize(book.bytes)
              : <>{!!lastRead(book) && locationOf(book).page + ' / '}{book.count}쪽</>}
            {lastRead(book) > 0 && <b>{progress(book)}%</b>}
          </div>
          {!!lastRead(book) && <progress aria-label="독서 진도" value={progress(book)} max="100" />}
        </div>
      </button>
      <Tool icon={Ellipsis} label={titleOf(book) + ' 관리'} onClick={() => showMenu(book)} />
    </article>
  }
  return <div className="library-view" onDragOver={e => { e.preventDefault(); setDrag(true) }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false) }}
    onDrop={e => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files) }}>
    <div className="shelf-content">
      <div className="shelf-heading">
        <h1>내 서재</h1>
        <input ref={input} type="file" accept=".pdf,application/pdf" multiple hidden onChange={e => {
          add(e.target.files); e.target.value = ''
        }} />
        <button className="quiet-btn" disabled={!!handling} onClick={openImport}>
          <Cloud size={18} />Drive에서 추가</button>
        <button className="forest-btn" disabled={!!handling} onClick={pick}><Plus size={20} />PDF 추가</button>
      </div>
      {!connected ? !connecting && <aside className="folder-access" aria-live="polite">
        <p>{shelf.state.popupBlocked ? '브라우저가 자동 연결을 막았어요. 이 사이트의 팝업을 허용해 주세요.'
          : shelf.pending() ? '기기에 저장된 기록이 있어요. Drive를 연결하면 동기화돼요.'
          : '저장한 책은 바로 읽을 수 있어요. 새 책과 진도를 받으려면 Drive를 연결하세요.'}</p>
        <button className="quiet-btn" disabled={connecting || !!handling} onClick={shelf.reconnect}>
          Drive 다시 연결
        </button>
      </aside> : (needAccess || folderError) && <aside className="folder-access" aria-live="polite">
        <p>{folderError || '등록한 폴더에서 새 책을 찾으려면 Google Drive 전체 파일 읽기를 허용하세요.'}</p>
        <button className="quiet-btn" disabled={checkingFolders || !!handling} onClick={() => shelf.checkFolders(needAccess)}>
          {checkingFolders ? '확인 중…' : needAccess ? '읽기 허용' : '다시 확인'}
        </button>
      </aside>}
      <section className="reading-feature">
        <div className="feature-text">
          <div className="feature-kicker"><BookOpen size={17} />{recent ? '이어서 읽기' : '체스 전자책 뷰어'}</div>
          <h2>{recent ? titleOf(recent) : featured ? '책을 읽으며 직접 두어 보세요' : '내 체스책으로 시작하세요'}</h2>
          {recent ? <div className="reading-progress">
            <span>{locationOf(recent).page} / {recent.count}쪽</span><progress value={progress(recent)} max="100" />{progress(recent)}%
          </div> : <p>{featured ? '책마다 읽던 위치와 기보, 메모를 저장할 수 있어요.'
            : 'Drive 폴더를 연결하면 서재를 열 때 새 PDF를 자동으로 찾아요.'}</p>}
          <button disabled={!!handling} onClick={() => featured ? openBook(featured.id) : openImport()}>
            {recent ? '계속 읽기' : featured?.sample ? '예제 책 열기' : featured ? '책 열기' : 'Drive 폴더 연결'} <ArrowRight size={17} />
          </button>
        </div>
      </section>
      <div className="shelf-controls">
        <div className="dropdown">
          <select aria-label="도서 필터" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">전체 도서</option><option value="personal">내 PDF</option>
            <option value="offline">오프라인</option>
            {Object.entries(statuses).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
            <option value="marks">북마크</option>
            {catalog && <option value="sample">예제 도서</option>}<option value="hidden">숨긴 도서</option>
          </select>
          <ChevronDown size={16} /><span>{filtered.length}</span>
        </div>
        <div className="shelf-search">
          <Search size={17} /><input placeholder="책 검색" aria-label="책 제목 검색" type="search"
            value={query} onChange={e => search(e.target.value)} />
        </div>
        <div className="layout-buttons">
          <Tool label="표지 보기" icon={LayoutGrid} aria-pressed={layout === 'grid'} onClick={() => layoutTo('grid')} />
          <Tool label="목록 보기" icon={List} aria-pressed={layout === 'list'} onClick={() => layoutTo('list')} />
          <Tool label="시리즈 보기" icon={LibraryBig} aria-pressed={layout === 'series'} onClick={() => layoutTo('series')} />
        </div>
      </div>
      <div className="shelf-downloads">
        {pending.length > 0 && <button disabled={!!handling || connecting} aria-haspopup="dialog"
          onClick={() => showDownloads(new Set(pending.map(row => row.fileId)))}>
          <Download size={16} />오프라인 저장
        </button>}
        <button disabled={!!handling} aria-haspopup="dialog" onClick={() => showRemoval('all')}>
          <HardDrive size={16} />저장 관리 {copies.length > 0 && <b>{copies.length}권</b>}
        </button>
      </div>
      {layout === 'series'
        ? <Series shelf={shelf} books={books} filtered={filtered} renderBook={renderBook} searching={!!query.trim()} />
        : <div className={'book-list ' + layout}>{filtered.map(renderBook)}</div>}
      {!filtered.length && !loading && (filter !== 'all' || query) &&
        <p className="shelf-empty">{query ? '검색 결과가 없습니다.' : '해당하는 도서가 없습니다.'}</p>}
      {filter === 'all' && !query && <button className="drop-file" onClick={pick} disabled={!!handling}>
        <FilePlus2 size={18} />PDF 추가<span>또는 이곳에 파일을 끌어 놓으세요.</span>
      </button>}
    </div>
    {drag && <div className="shelf-drop">여기에 PDF를 놓으세요.</div>}
    {(busy || message) && <div className="study-notice" role="status">{busy || message}
      {shelf.state.cancelOpen && <Tool label="열기 취소" icon={X} onClick={shelf.state.cancelOpen} />}
      {!busy && <Tool label="알림 닫기" icon={X} onClick={() => shelf.set({ message: '' })} />}</div>}
    {menu && <BookOptions shelf={shelf} book={menu} manage={manageBook} close={() => showMenu(null)}
      convert={() => { convertBook(menu); showMenu(null) }} />}
    {workbook && <ImportBook shelf={shelf} book={workbook} close={() => convertBook(null)}
      manage={id => showBank(id,true)} showBank={showBank} />}
    {download && <BulkImport shelf={shelf} downloadIds={download} close={() => showDownloads(null)} />}
    {remove && <DeviceCopies shelf={shelf} single={remove === 'all' ? null : remove} close={() => showRemoval(null)} />}
    {importing && <DriveImport shelf={shelf} close={() => showImport(false)} settings={showDrive}
      added={() => { setFilter('all'); search(''); showImport(false) }} />}
    {needPdf && <OpenLinkedPdf shelf={shelf} book={needPdf} />}
  </div>
}
