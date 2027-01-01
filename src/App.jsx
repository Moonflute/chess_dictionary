import { createElement, Component, lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Board from './Board.jsx'
import Icon from './Icon'
import OpeningStudy from './OpeningStudy'
import Lectures from './Lectures'
import Practice from './Practice.jsx'
import { recordOpening } from './bank/store.js'
import { openingHistory, roundEntry } from './learning/openings.js'
import { dayKey } from './learning/records.js'
import { SampleFilter, MoveStats } from './Rapid'
import { moveLabel, notation, play, positionKey, replay, seek, start } from './position'
import { candidates, displayName, guideMatch, lookup, rapidStats, search, searchGuide, searchIndex, videoLine } from './library'
import { BookOpen, LibraryBig, Presentation, Target, CircleHelp, LogOut, Upload, X } from 'lucide-react'
import { ChartColumn, Cpu, Puzzle } from 'lucide-react'
import Analysis from './learning/Analysis'
import Review from './learning/Review'
import Stats from './learning/Stats'
import { startingBoard } from './reader/study'
import { Shelf } from './reader/shelf'
import { isModuleFailure, openLatest, updateMessage } from './update'
import Library from './reader/Library'
import { DriveButton, DriveSettings } from './reader/DriveSettings'
import { Modal, Tool as StudyTool } from './reader/controls'
import StudyHub from './StudyHub'
import './App.css'
import './reader/library.css'
import './reader/reader.css'
import './learning/learning.css'
import { BoardThemes, ThemeButton } from './themes/Appearance'

const ProblemBank = lazy(() => import('./bank/ProblemBank'))
const Reader = lazy(() => import('./reader/Reader'))

const World = lazy(() => import('./world/World.jsx'))

class WorldBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <div className="world-loading" role="alert">3D 화면을 열 수 없습니다. 연결과 브라우저의 WebGL 2 지원을 확인하세요.</div>
      : this.props.children
  }
}

function Tool({ name, label, onClick, disabled }) {
  return <button type="button" className="tool" aria-label={label} title={label}
    disabled={disabled} onClick={onClick}><Icon name={name} size={19} /></button>
}

function MoveBar({ line, jump, message, report }) {
  const strip = useRef(null)
  const { moves, cursor } = line
  useEffect(() => {
    const bar = strip.current
    const active = bar.querySelector('[aria-current]')
    bar.scrollLeft = active ? active.offsetLeft - bar.clientWidth / 2 : 0
  }, [cursor, moves])

  async function copy() {
    try {
      await navigator.clipboard.writeText(notation(moves.slice(0, cursor)))
      report('현재 수까지 기보를 복사했습니다.')
    } catch {
      report('기보를 복사할 수 없습니다. 브라우저 권한을 확인하세요.')
    }
  }

  return <>
    <div className="history">
      <span className="label">기보</span>
      <div ref={strip} className="strip">
        {!moves.length && <span className="muted">아직 둔 수가 없습니다.</span>}
        {moves.map((m, i) => <button key={i} className={i >= cursor ? 'future' : ''}
          aria-current={cursor === i + 1 ? 'step' : undefined} onClick={() => jump(i + 1)}>
          {i % 2 === 0 && <span>{i / 2 + 1}.</span>}{m}
        </button>)}
      </div>
      <Tool name="copy" label="현재 기보 복사" disabled={!cursor} onClick={copy} />
    </div>
    <div className="transport">
      <Tool name="first" label="처음 위치" disabled={!cursor} onClick={() => jump(0)} />
      <Tool name="left" label="이전 수 · 무르기" disabled={!cursor} onClick={() => jump(cursor - 1)} />
      <span className="step">{cursor} <span>/ {moves.length}</span></span>
      <Tool name="right" label="다음 수" disabled={cursor === moves.length} onClick={() => jump(cursor + 1)} />
      <Tool name="last" label="마지막 위치" disabled={cursor === moves.length} onClick={() => jump(moves.length)} />
    </div>
    {message && <div role="status" className="toast">{message}</div>}
  </>
}

function Explorer({ data, game, history, onPlay, onPreview, open, browse, band, setBand }) {
  const [expanded, expand] = useState(false)
  const { lastNamed, note } = lookup(data, history)
  const entry = data.positions[positionKey(game.fen())]
  const current = data.openings[entry?.index]
  const title = current || lastNamed
  const available = !!data.rapid.positions[positionKey(game.fen())]
  const sample = band === 'book' ? null : rapidStats(data, game, band)
  const choices = candidates(data, game, sample)
  const guide = guideMatch(data.guides, history)
  const course = guide && data.guides.find(g => g.id === guide.item.family)
  const played = game.history().join(' ')
  const lesson = history.length >= 5 && data.lessons.find(
    course => (course.moves.join(' ') + ' ').startsWith(played + ' '))
  const first = !history.length
  const linked = lesson || current
  const visible = expanded ? choices : choices.slice(0, 4)
  return <div className="pane explorer">
    <section className="intro">
      {!first && !current && lastNamed && <div className="previous">마지막으로 확인한 오프닝</div>}
      <div className="heading">
        <h1>{first ? '백의 첫 수' : title ? displayName(title) : '사전 밖의 수순'}</h1>
        {title && <span className="eco">{title.eco}</span>}
      </div>
      {title && displayName(title) !== title.name && <div className="subtitle">{title.name}</div>}
      {first && <p>기물을 눌러 이동할 칸을 고르거나 직접 끌어서 두세요.</p>}
      {note && <p className="note"><b>{moveLabel(history.at(-1).san, history.length - 1)}</b> {note}</p>}
      {guide ? <button className="link" onClick={() => open(guide.item, guide.cursor)}>
        <Icon name="book" size={16} />{guide.title} {guide.cursor < history.length
          ? moveLabel(guide.item.moves[guide.cursor - 1], guide.cursor - 1) + '부터 해설 보기'
          : '변형과 계획 보기'} <Icon name="right" size={14} />
      </button> : linked && <button className="link" onClick={() => open(linked, history.length)}>
        <Icon name="book" size={16} />{lesson ? '대표 수순과 계획 보기' : '사전에서 수순 보기'} <Icon name="right" size={14} />
      </button>}
    </section>
    <div className="section-head choices">
      <h2>{sample ? '실전에서 둔 수' : '후보 수'} <span>{choices.length}</span></h2>
      <SampleFilter data={data.rapid} band={band} setBand={setBand} sample={sample} available={available} />
    </div>
    {visible.map(({ uci, san, title, note, opening, stats }) => <button key={uci} className="candidate"
      onClick={() => onPlay(san)} onMouseEnter={() => onPreview(uci)} onMouseLeave={() => onPreview(null)}
      onFocus={() => onPreview(uci)} onBlur={() => onPreview(null)}>
      <span className="san">{san}</span>
      <span className="choice-body">
        <strong>{title || '후속 수순'}</strong>
        {(note || (opening && opening.name !== title)) && <small>{note || opening.name}</small>}
        {stats && <MoveStats stats={stats} total={sample.total} />}
      </span>
      <Icon name="arrow" size={17} />
    </button>)}
    {choices.length > 4 && <button className="more" aria-expanded={expanded} onClick={() => expand(!expanded)}>
      {expanded ? '접기' : '다른 수 ' + (choices.length - 4) + '개 더 보기'} <Icon name="down" size={16} />
    </button>}
    {!choices.length && <div className="empty">
      <p>{game.isCheckmate() ? '체크메이트입니다.' : game.isStalemate() ? '스테일메이트입니다.' :
        '이 국면에서 이어지는 사전 수순이 없습니다. 체스판에서 계속 두거나 이전 수로 돌아갈 수 있습니다.'}</p>
      <button className="link" onClick={browse}>오프닝 사전 열기 <Icon name="arrow" /></button>
    </div>}
    {course && <Lectures key={course.id} videos={data.videos} family={course.id}
      title={course.shortTitle} line={videoLine(course, history)} />}
  </div>
}

function Catalog({ data, query, onQuery, open, progress, retry }) {
  const [limit, setLimit] = useState(30)
  const [filter, setFilter] = useState('all')
  const index = useMemo(() => searchIndex(data), [data])
  const matches = useMemo(() => search(index, query), [index, query])
  const guides = data.guides.map(guide => ({ guide, item: searchGuide(guide, query) })).filter(row => row.item)
  const lessons = matches.filter(row => row.id && !guides.some(({ guide }) => guide.lines.some(l => l.id === row.id)))
  const rows = matches.filter(row => !row.id)
  const studied = data.guides.flatMap(guide => guide.lines.filter(line => progress[line.id]).map(item => ({
    guide, item, record: progress[item.id],
  })))
  const saved = studied.filter(row => row.record.saved)
  const missed = studied.filter(row => row.record.missed?.length)
  const filtered = filter === 'saved' ? saved : missed
  return <div className="pane catalog">
    <h1>오프닝 찾기</h1>
    {(saved.length > 0 || missed.length > 0) && <div className="guide-tabs" role="group" aria-label="학습 목록">
      <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>전체</button>
      <button aria-pressed={filter === 'saved'} onClick={() => setFilter('saved')}>저장한 수순 {saved.length}</button>
      <button aria-pressed={filter === 'missed'} onClick={() => setFilter('missed')}>다시 풀기 {missed.length}</button>
    </div>}
    {filter !== 'all' ? <>
      {!filtered.length && <p className="empty">{filter === 'saved' ? '해설에서 관심 수순을 저장해 보세요.' : '다시 풀 수순이 없습니다.'}</p>}
      {filtered.map(({ guide, item, record }) => <button key={item.id} className="list-row"
        onClick={() => filter === 'saved' ? open(item, item.start) : retry(item)}>
        <span className="eco">{item.eco}</span>
        <span className="choice-body"><strong>{guide.shortTitle} · {item.label}</strong>
          <small>{record.rounds ? '연습 ' + record.rounds + '회 · 최근 정답 ' + record.correct + '/' + record.total : '저장한 수순'}
            {!!record.missed?.length && ' · 다시 볼 수 ' + record.missed.length + '개'}</small></span>
        <Icon name="right" />
      </button>)}
    </> : <>
    <div className="search">
      <Icon name="search" />
      <input type="search" aria-label="오프닝 검색" placeholder="이름, ECO 코드 또는 수순 검색"
        value={query} onChange={e => { onQuery(e.target.value); setLimit(30) }} />
    </div>
    {guides.length > 0 && <>
      <div className="section-head"><h2>오프닝 해설</h2></div>
      {guides.map(({ guide, item }) => {
        const routes = guide.lines.filter(l => l.section === 'routes')
        const games = guide.lines.filter(l => l.section === 'game')
        const showingGame = item.section === 'game'
        return <button key={guide.id} className="list-row guide-entry" onClick={() => open(item, item.start)}>
          <span className="eco">{query ? item.eco : guide.eco}</span>
          <span className="choice-body"><strong>{guide.title}</strong>
            <small>{query ? item.variation : routes.slice(0, 4).map(l => l.label).join(' · ')}
              {!query && routes.length > 4 && ' 외 ' + (routes.length - 4) + '개'}</small>
            <small>{showingGame
              ? (item.match ? '전체 ' + Math.ceil(item.moves.length / 2) + '수 · PGN 저장' : item.credit)
              : '대표 변형 ' + routes.length + '개 · ' + guide.sections[1].name + ' · 실전 ' + games.length + '국'}</small></span>
          <Icon name="arrow" />
        </button>
      })}
    </>}
    {lessons.length > 0 && <>
      <div className="section-head"><h2>대표 수순</h2><span>시범 해설 {lessons.length}편</span></div>
      {lessons.map(item => <button className="list-row" key={item.id} onClick={() => open(item)}>
        <span className="eco">{item.eco}</span>
        <span className="choice-body"><strong>{item.title}</strong><small>{item.variation}</small></span>
        <Icon name="right" />
      </button>)}
    </>}
    <div className="section-head"><h2>전체 기보</h2><span>{rows.length.toLocaleString('ko-KR')}개 수순</span></div>
    {rows.slice(0, limit).map(item => <button className="list-row" key={item.moves.join(' ')} onClick={() => open(item)}>
      <span className="eco">{item.eco}</span>
      <span className="choice-body"><strong>{displayName(item)}</strong>
        <small className="moves">{notation(item.moves)}</small></span>
      <Icon name="right" />
    </button>)}
    {rows.length > limit && <button className="more" onClick={() => setLimit(limit + 30)}>30개 더 보기 <Icon name="down" /></button>}
    {!matches.length && !guides.length && <p className="empty">검색 결과가 없습니다. 영문 이름이나 수순으로도 찾아보세요.</p>}
    </>}
  </div>
}

function Study({ data, study, game, history, jump, branch, back }) {
  const { item, cursor, moves } = study
  const { note } = lookup(data, history)
  const next = moves[cursor]
  return <div className="pane study">
    <button className="link" onClick={back}><Icon name="left" size={15} />
      {study.origin ? study.origin.item.label + ' 해설로 돌아가기' : '사전 목록'}</button>
    <div className="heading"><h1>{item.title || displayName(item)}</h1><span className="eco">{item.eco}</span></div>
    {item.variation && <h2>{item.variation}</h2>}
    {displayName(item) !== item.name && <div className="subtitle">{item.name}</div>}
    <div className="playline">
      {moves.map((m, i) => <button key={i} onClick={() => jump(i + 1)}
        aria-current={cursor === i + 1 ? 'step' : undefined} className={i >= cursor ? 'future' : ''}>
        {i % 2 === 0 && <span>{i / 2 + 1}.</span>}{m}
      </button>)}
    </div>
    {note && <p className="note"><b>{moveLabel(moves[cursor - 1], cursor - 1)}</b> {note}</p>}
    <div className="study-actions">
      <button className="primary" onClick={() => jump(next ? cursor + 1 : 0)}>
        {next ? '다음 수  ' + moveLabel(next, cursor) : '처음부터 보기'} <Icon name={next ? 'right' : 'reset'} size={15} />
      </button>
      <button className="secondary" onClick={branch}>이 위치에서 두기</button>
    </div>
    {item.id && <section className="plans">
      <h2>양쪽의 계획</h2>
      <h3><i className="stone white" />백의 계획</h3><p>{item.white}</p>
      <h3><i className="stone black" />흑의 계획</h3><p>{item.black}</p>
      <a className="link" href={item.source} target="_blank" rel="noreferrer">참고 자료 <Icon name="external" size={14} /></a>
    </section>}
    {!item.id && <p className="muted">현재 위치에서 이어지는 사전 후보가 {candidates(data, game).length}개 있습니다.</p>}
  </div>
}

function InstallHelp({ installed, install, status }) {
  const info = {
    saving: '앱을 이 기기에 설치할 준비를 하고 있습니다.',
    ready: '앱 설치 준비 완료 · 로그인에는 인터넷이 필요합니다.',
    update: '새 버전이 준비됐습니다. 새로고침하면 적용됩니다.',
    failed: '오프라인 저장을 마치지 못했습니다. 인터넷 연결과 저장 공간을 확인한 후 다시 열어 주세요.',
    unavailable: '현재 환경에서는 오프라인 저장을 사용할 수 없습니다.',
  }
  return <section className="install-help" aria-label="앱 설치와 오프라인 사용">
    <div className="install-row">
      <img src={import.meta.env.BASE_URL + 'icons/icon-192.png'} width="40" height="40" alt="" />
      <h3>{installed ? '오프라인 사용' : '앱 설치와 오프라인 사용'}</h3>
      {install && <button className="primary" onClick={install}>앱 설치</button>}
    </div>
    <p role="status">{info[status]}</p>
    {!installed && !install && <p>iPhone과 iPad는 Safari의 공유 메뉴에서 ‘홈 화면에 추가’를 선택하세요.
      Android는 Chrome 메뉴의 ‘홈 화면에 추가’, PC는 브라우저의 설치 메뉴를 이용하세요.</p>}
  </section>
}

function Workspace({ ref, data, pwa, tab, selectTab, shelf, progress }) {
  const [line, setLine] = useState(start)
  const [original, saveOriginal] = useState(null)
  const [study, setStudy] = useState(null)
  const [mode, setMode] = useState('explore')
  const [query, setQuery] = useState('')
  const [band, setBand] = useState('book')
  const [orientation, orient] = useState('white')
  const [preview, setPreview] = useState(null)
  const [message, report] = useState('')
  const help = useRef(null)
  const world = useRef(null)
  const practice = useRef(null)
  const [visit, setVisit] = useState(() => tab === 'dictionary' && location.pathname === import.meta.env.BASE_URL + '3d.html'
    ? { line: start, orientation: 'white' } : null)
  const exploring = mode === 'explore' || (tab === 'dictionary' && (mode === 'practice' || mode === 'retry'))
  const reading = mode === 'study'
  const practicing = tab === 'exercise'
  const visible = tab === 'dictionary' || practicing
  const active = reading ? study : line
  const game = useMemo(() => replay(active.moves, active.cursor), [active])
  const history = useMemo(() => game.history({ verbose: true }), [game])
  const white = game.turn() === 'w'

  function clear() {
    setPreview(null)
    report('')
  }

  function enterWorld() {
    clear()
    setVisit(practicing ? practice.current : { line: active, orientation })
  }

  useEffect(() => {
    if (visit && !world.current.open) world.current.showModal()
  }, [visit])

  function leaveWorld() {
    setVisit(null)
    if (location.pathname === import.meta.env.BASE_URL + '3d.html') {
      window.history.replaceState(window.history.state, '', import.meta.env.BASE_URL)
    }
  }

  function navigate(next) {
    clear()
    if (next !== mode && (next === 'practice' || next === 'retry' || practicing)) window.scrollTo(0, 0)
    selectTab(next === 'practice' || next === 'retry' ? 'exercise' : 'dictionary')
    setMode(next)
  }

  function jump(cursor) {
    clear()
    const setter = reading ? setStudy : setLine
    setter(current => seek(current, cursor))
  }

  const viewed = tab==='dictionary' && reading && study?.item.section && study.item.id
  useEffect(() => {
    if (!viewed) return
    const key = 'view:'+viewed+':'+dayKey(new Date())
    if (!shelf.state.openingLog.fields[key]) recordOpening(shelf,key,true)
  },[viewed,shelf])

  function open(item, cursor = 0, origin) {
    setStudy({ item, moves: item.moves, cursor: Math.min(cursor, item.moves.length), origin })
    navigate('study')
  }

  useImperativeHandle(ref,() => ({ open }))

  function retry(item) {
    setStudy({ item, moves: item.moves, cursor: progress[item.id].missed[0] })
    navigate('retry')
  }

  function branch(san) {
    if (!original) saveOriginal(line)
    const fork = { moves: study.moves.slice(0, study.cursor), cursor: study.cursor }
    setLine(san ? play(fork, san) : fork)
    navigate('explore')
  }

  function makeMove(san) {
    if (reading && active.moves[active.cursor] === san) jump(active.cursor + 1)
    else if (reading) branch(san)
    else {
      setLine(play(line, san))
      navigate('explore')
    }
  }

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => report(''), 2400)
    return () => clearTimeout(timer)
  }, [message])

  useEffect(() => {
    function keyboard(e) {
      if (!visible || practicing || mode === 'catalog' || document.querySelector('dialog[open]') || e.target.closest('input, textarea, select, [contenteditable]') ||
        e.altKey || e.ctrlKey || e.metaKey) return
      const delta = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (!delta) return
      e.preventDefault()
      const setter = reading ? setStudy : setLine
      setter(current => seek(current, current.cursor + delta))
      setPreview(null)
      report('')
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [reading, mode, practicing, visible])

  if (tab === 'lectures' || tab === 'practice') return <StudyHub data={data} key={tab}
    practice={tab === 'practice'} progress={progress} retry={retry} startPractice={item => {
      setStudy({ item, moves: item.moves, cursor: 0 })
      navigate('practice')
    }} />
  if (!visible) return null

  return <>
    <header className="dictionary-header"><div className="header-inner">
      <div className="brand">체스 오프닝 사전</div>
      <nav aria-label="학습 방식">
        <button aria-pressed={exploring} onClick={() => navigate('explore')}>포지션 탐색</button>
        <button aria-pressed={!exploring} onClick={() => navigate('catalog')}>사전 목록</button>
        <button className="world-nav" aria-haspopup="dialog" onClick={enterWorld}>
          <Icon name="cube" size={17} />체스판 속으로
        </button>
      </nav>
      <div className="settings">
        <button className="help" aria-label="사용법" title="사용법" onClick={() => help.current.showModal()}><Icon name="help" size={20} /></button>
      </div>
    </div></header>
    <main className={mode === 'catalog' ? 'catalog-view' : undefined}>
      {practicing ? <Practice ref={practice} data={data} study={study} previous={progress[study.item.id]}
        save={session => recordOpening(shelf,'round:'+crypto.randomUUID(),roundEntry(study.item.id,session))}
        retry={mode === 'retry'} close={() => navigate('study')} review={ply => open(study.item, ply)} /> : <>
      <section className="workspace" aria-label="체스판과 기보">
        <div className="board-head">
          <div className="turn"><i className={'stone ' + (white ? 'white' : 'black')} />
            {game.isCheckmate() ? '체크메이트' : game.isStalemate() ? '스테일메이트' : (white ? '백' : '흑') + ' 차례'}
            {game.isCheck() && !game.isCheckmate() && ' · 체크'}
          </div>
          {original && !reading && <button className="return" onClick={() => {
            setLine(original)
            saveOriginal(null)
            navigate('explore')
          }}>내 기보로 복귀</button>}
          {reading && <button className="return" onClick={() => navigate('explore')}>탐색으로 복귀</button>}
          <button className="enter-world" aria-label="체스판 속으로" aria-haspopup="dialog" title="체스판 속으로"
            onClick={enterWorld}><Icon name="cube" size={17} /><span>체스판 속으로</span><b>3D</b></button>
          <button className="board-utility" aria-label="판 뒤집기" title="판 뒤집기"
            onClick={() => orient(whiteSide => whiteSide === 'white' ? 'black' : 'white')}>
            <Icon name="flip" size={17} /><span>판 뒤집기</span>
          </button>
          <button className="board-utility" aria-label={reading ? '처음으로' : '초기화'} title={reading ? '처음으로' : '초기화'} onClick={() => {
            if (reading) jump(0)
            else { setLine(start); clear() }
          }}><Icon name="reset" size={16} /><span>{reading ? '처음으로' : '초기화'}</span></button>
        </div>
        <Board positionKey={mode + orientation + game.fen()} game={game} last={history.at(-1)} orientation={orientation}
          preview={preview} onPlay={makeMove} onMessage={report} />
        <MoveBar line={active} jump={jump} message={message} report={report} />
      </section>
      <aside aria-label={exploring ? '포지션 탐색' : '오프닝 사전'}>
        {exploring && <Explorer key={game.fen()} data={data} game={game} history={history} band={band} setBand={setBand}
          open={open} onPlay={makeMove} onPreview={setPreview} browse={() => navigate('catalog')} />}
        {mode === 'catalog' && <Catalog data={data} query={query} onQuery={setQuery} open={open} progress={progress} retry={retry} />}
        {reading && study.item.section && <OpeningStudy key={study.item.id} data={data} study={study} history={history}
          record={progress[study.item.id]} save={record => recordOpening(shelf,'saved:'+study.item.id,record.saved)}
          practice={() => navigate('practice')}
          jump={jump} branch={() => branch()} back={() => navigate('catalog')} open={open} />}
        {reading && !study.item.section && <Study study={study} data={data} game={game} history={history}
          jump={jump} branch={() => branch()} back={() => {
            if (study.origin) { clear(); setStudy(study.origin) }
            else navigate('catalog')
          }} />}
      </aside>
      </>}
    </main>
    <dialog className="world-dialog" ref={world} aria-label="체스판 속으로" onClose={leaveWorld}>
      <button className="leave-world" onClick={() => world.current.close()} aria-label="사전으로 복귀" title="사전으로 복귀 (Esc)">
        <Icon name="left" /><span>사전으로</span>
      </button>
      {visit && <WorldBoundary>
        <Suspense fallback={<div className="world-loading" role="status">체스판 속으로 들어가는 중…</div>}>
          <World data={data} initial={visit.line} orientation={visit.orientation} />
        </Suspense>
      </WorldBoundary>}
    </dialog>
    <dialog ref={help} aria-label="사용법과 자료 출처">
      <div className="section-head"><h2>체스 오프닝 사전</h2>
        <Tool name="close" label="닫기" onClick={() => help.current.close()} /></div>
      <InstallHelp {...pwa} />
      <h3>포지션 탐색</h3>
      <p>기물을 끌거나 출발 칸과 도착 칸을 차례로 누르세요. 점은 이동할 칸, 원은 잡을 수 있는 칸입니다. 같은 기물을 다시 누르면 선택이 풀립니다. 후보 수에 마우스를 올리면 이동 경로가 보입니다.</p>
      <p>키보드로 체스판에 들어가면 방향키로 칸을 이동하고 Enter로 선택합니다. 판 밖에서는 좌우 방향키로 기보를 넘깁니다.</p>
      <h3>오프닝 사전</h3>
      <p>주요 오프닝의 한글 이름, 영문명, ECO 코드나 기보로 검색하세요. 학습 도중 ‘이 위치에서 두기’를 선택하면 내 기보를 보존한 채 다른 수를 둘 수 있습니다.</p>
      <h3>체스판 속으로</h3>
      <p>휴대폰은 상단 ‘오프닝 사전’ 오른쪽의 ‘체스판 속으로’를, PC는 판 위의 ‘체스판 속으로’ 또는 ‘3D’를 누르세요. 산책에서 기보를 재생하며 오르골과 공간 음향을 켜 보세요. 멀티버스에서는 오프닝 분기를 탐색하고 레이저 미로에서는 공격 칸을 피해 이동합니다. 사전으로 돌아오면 원래 기보와 위치가 유지됩니다.</p>
      <h3>수순 연습</h3>
      <p>해설에서 ‘수순 연습’을 눌러 백, 흑 또는 양쪽을 연습하세요. 실전은 수별 해설이 있는 초반까지 연습합니다. 마친 연습의 오답과 힌트를 본 수는 사전의 ‘다시 풀기’에 모입니다. 저장한 수순과 연습 기록은 내 Drive에 동기화돼요.</p>
      <h3>자료 출처</h3>
      <p>리체스 기보 {data.openings.length.toLocaleString('ko-KR')}개 중 {data.guides.length}개 오프닝 계열에 한국어 학습 자료를 제공하고 있습니다. 사전에서는 학습할 수를 먼저 보여줍니다. 실전 빈도는 리체스의 2025년 9월 래피드 일부를 집계한 값입니다. 두 순서 모두 엔진 평가와 무관합니다.</p>
      <a className="link" href={data.source} target="_blank" rel="noreferrer">Lichess Chess Openings · {data.license} <Icon name="external" size={14} /></a>
      <details className="references">
        <summary>실전 표본과 이론 참고 자료</summary>
        <a href={data.rapid.source} target="_blank" rel="noreferrer">Lichess · 래피드 표본 원본 (CC0)</a>
        {Object.values(data.references).map(ref => <a key={ref.url} href={ref.url} target="_blank" rel="noreferrer">{ref.title}</a>)}
      </details>
    </dialog>
  </>
}

const tabs = [
  ['library', '서재', LibraryBig], ['dictionary', '오프닝 사전', BookOpen],
  ['lectures', '강의', Presentation], ['practice', '연습', Target],
  ['bank', '문제은행', Puzzle], ['analysis', '분석', Cpu], ['stats', '통계', ChartColumn],
]

function StudyPack({ shelf, back }) {
  const input = useRef(null)
  const { catalogBusy, catalogError, connected, connecting } = shelf.state
  return <main className="library-view">
    <section className="study-pack">
      <BookOpen size={32} />
      <h1>오프닝 학습 자료</h1>
      {connected ? <p>오프닝 사전, 강의, 오프닝 연습과 예제 4권을 쓰려면 <b>Chess-Study.chess</b> 파일을 한 번만 등록하세요.
        내 Drive에 저장돼 다른 기기에서도 열립니다.</p>
        : <p>이 기기에서 학습 자료를 불러오려면 Drive를 다시 연결하세요.</p>}
      <p>내 PDF를 읽거나 Drive 폴더를 연결할 때는 이 파일이 필요 없어요.</p>
      <input type="file" hidden ref={input} onChange={e => {
        const file = e.target.files[0]
        e.target.value = ''
        if (file) shelf.studyPack(file)
      }} />
      <div className="modal-actions">
        <button className="quiet-btn" onClick={back}>서재로 돌아가기</button>
        {connected ? <button className="forest-btn" disabled={!!catalogBusy} onClick={() => input.current.click()}>
          <Upload size={17} />학습 자료 선택
        </button> : <button className="forest-btn" disabled={connecting} onClick={shelf.reconnect}>
          {connecting ? '연결 중…' : 'Drive 다시 연결'}
        </button>}
      </div>
      {catalogBusy && <p role="status">{catalogBusy}</p>}
      {catalogError && <p role="alert">{catalogError}</p>}
    </section>
  </main>
}

export default function App({ session, logout, pwa }) {
  const [shelf] = useState(() => new Shelf(session))
  const { reader, storageError, error, syncError, catalog, openingLog } = useSyncExternalStore(shelf.subscribe, shelf.snapshot)
  const history = useMemo(() => openingHistory(openingLog.fields,catalog?.data.guides),[openingLog.fields,catalog])
  const workspace = useRef(null)
  const notice = storageError || error || syncError
  const needsUpdate = isModuleFailure(notice)
  const [tab, selectTab] = useState(() => location.pathname.endsWith('/3d.html') ? 'dictionary' : 'library')
  const [opening, setOpening] = useState(false)
  const [bank, focusBank] = useState({})
  const [card, focusCard] = useState('')
  const [analysis, analyze] = useState(startingBoard)
  const review = tab === 'practice' && !opening
  const packTab = !review && ['dictionary','lectures','practice','exercise'].includes(tab)
  function source(id,page) {
    switchTab('library')
    shelf.open(id,false,page)
  }
  const [modal, show] = useState('')
  const showDrive = () => { shelf.set({ error: '' }); show('drive') }
  const close = () => show('')
  function switchTab(next) {
    if (next !== tab) shelf.state.cancelOpen?.()
    if (next !== 'bank') focusBank({})
    if (next !== 'practice') focusCard('')
    window.scrollTo(0, 0)
    if (tab === 'library' && next === 'library') shelf.refreshLibrary()
    selectTab(next)
  }
  function navigate(next) {
    if (next === 'library' && shelf.state.popupBlocked) shelf.maintainConnection(true)
    switchTab(next)
  }
  useEffect(() => shelf.monitor(), [shelf])

  const readerId = reader?.id
  useEffect(() => {
    if (!readerId) return
    window.history.pushState(null, '', '#reader')
    const exit = () => shelf.set({ reader: null })
    window.addEventListener('popstate', exit)
    return () => window.removeEventListener('popstate', exit)
  }, [readerId, shelf])

  return <BoardThemes>
    {!reader && <header className="study-header">
      <div className="study-bar">
        <button className="study-brand" onClick={() => navigate('library')}>
          <img src={import.meta.env.BASE_URL + 'favicon.svg'} alt="" />Chess Study
        </button>
        <nav aria-label="주 메뉴">{tabs.map(([key, label, glyph]) =>
          <button key={key} aria-pressed={(tab === 'exercise' ? 'practice' : tab) === key}
            onClick={() => navigate(key)}>{createElement(glyph, { size: 18 })}{label}</button>)}
        </nav>
        <div className="study-settings">
          <DriveButton shelf={shelf} onClick={showDrive} />
          <ThemeButton />
          <StudyTool icon={LogOut} size={19} onClick={logout} label="로그아웃" />
          <StudyTool icon={CircleHelp} size={21} onClick={() => show('help')} label="도움말" />
        </div>
      </div>
    </header>}
    {tab === 'library' && (reader ? <Suspense fallback={<div className="loading">책을 여는 중…</div>}>
      <Reader shelf={shelf} showDrive={showDrive} exit={() => window.history.back()} />
    </Suspense> : <Library shelf={shelf} showDrive={showDrive}
      showBank={(id,management) => { focusBank({ initialBook:id,management }); switchTab('bank') }} />)}
    {tab === 'practice' && <div className="practice-switch">
      <div className="learn-switch">
        <button aria-pressed={!opening} onClick={() => setOpening(false)}>내 문제</button>
        <button aria-pressed={opening} onClick={() => setOpening(true)}>오프닝 연습</button>
      </div>
    </div>}
    {review && <Review shelf={shelf} source={source} initialCard={card} library={() => switchTab('library')} />}
    {tab === 'bank' && <Suspense fallback={<div className="loading">문제은행을 여는 중…</div>}>
      <ProblemBank shelf={shelf} initialBook="" {...bank} source={source} library={() => switchTab('library')}
        analyze={board => { analyze(board); switchTab('analysis') }} />
    </Suspense>}
    {tab === 'stats' && <Stats shelf={shelf} source={source} openings={history}
      problem={(book,key) => { focusBank({ initialBook:book,initialProblem:key }); switchTab('bank') }}
      review={id => { setOpening(false); focusCard(id); switchTab('practice') }}
      study={line => {
        switchTab('dictionary')
        if (line) workspace.current?.open(line,line.start)
      }} />}
    {tab === 'analysis' && <Analysis board={analysis} update={analyze} />}
    {catalog ? <Workspace ref={workspace} data={catalog.data} shelf={shelf} progress={history.progress}
      pwa={pwa} tab={packTab ? tab : 'library'} selectTab={selectTab} />
      : packTab && <StudyPack shelf={shelf} back={() => switchTab('library')} />}
    {modal === 'help' && <Modal title="체스 서재 사용법" close={close}>
      <p>‘Drive에서 추가’에서 폴더를 확인한 뒤 책을 체크하지 않고 ‘서재에 추가’를 누르세요. 서재를 열 때 새 책이 자동으로 등록돼요. 책을 열면 Drive에서 바로 읽고 진도와 메모를 저장해요.</p>
      <p>인터넷 없이 읽고 싶은 책만 ‘⋯ → 오프라인 저장’으로 받으세요. 책 목록 위 ‘오프라인 저장’에서는 여러 권을 고를 수 있어요. 기기에 있는 원본은 ‘PDF 추가’로 등록하세요.</p>
      <p>문제집에서 ‘⋯ → 문제집으로 변환’을 누르면 문제은행에서 책별 또는 전체 문제를 풀 수 있어요. ‘검토 필요’ 문제는 배치와 정답을 확인하고 저장하세요.</p>
      <p>문제은행의 ‘변환 관리’에서 책을 고르면 인식률과 검토 사유가 보여요. 목록에서 문제를 골라 재처리하거나 직접 수정하세요.</p>
      <p>‘저장 관리’에서 일부 또는 전체를 선택하고 삭제하면 이 기기의 사본만 지워져요. Drive 원본과 학습 기록은 유지돼요. 한 권만 지우려면 ‘⋯ → 이 기기에서 삭제’를 누르세요.</p>
      <p>검색창 옆 책장 아이콘을 누르면 시리즈별로 볼 수 있어요. ‘시리즈 만들기’에서 여러 권을 묶거나 책 옆 ‘⋯’에서 표시 제목과 권 번호를 바꿀 수 있어요. 원래 파일명은 유지됩니다.</p>
      <p>개인 기기는 구름 아이콘에서 30일간 로그인 유지를 켤 수 있어요. Drive 권한이 만료돼도 기기에 받은 책을 읽을 수 있습니다. 기기를 바꾸기 전에는 Drive를 다시 연결해 동기화 완료를 확인하세요.</p>
      <p>오프닝 사전 탭에서 학습 자료를 등록하면 예제 4권도 볼 수 있습니다. 사이트 데이터를 지우기 전 Drive 동기화를 확인하세요.</p>
      <p>팔레트 버튼에서 체스판과 기물, 착수음을 설정하세요. 책에서는 체스판 도구 줄에 있어요. 별표로 조합을 담고 ‘적용’을 누르면 이 기기에 저장돼요.</p>
      <h3>책을 보면서 두기</h3>
      <p>오른쪽 위 ‘배치’에서 체스판을 위·아래·왼쪽·오른쪽으로 옮기세요. 책마다 휴대폰 세로 화면과 넓은 화면의 위치와 비율을 따로 기억해요.</p>
      <p>책만 읽으려면 ‘배치’에서 ‘체스판 끄기’를 누르세요. 판 인식과 기보 연결도 멈춰요. 나이트 아이콘으로 다시 켤 수 있어요. 잠시 숨기려면 ‘체스판 접기’를 누르세요.</p>
      <p>분할선을 끌어 화면 크기를 조절하세요. PDF를 스크롤하거나 페이지 번호를 입력하세요. 휴대폰에서는 두 손가락으로 확대·축소하고 본문을 두 번 눌러 너비에 맞출 수 있어요. ‘집중’을 누르면 상단 메뉴가 숨겨지고 오른쪽 위 버튼으로 돌아올 수 있어요.</p>
      <p>기물을 탭한 뒤 도착 칸을 탭하거나 끌어 두세요. 체스판 아래 ‘빈 판 배치’로 새로 만들거나 위쪽 ‘배치 편집’으로 현재 판을 고칠 수 있어요.</p>
      <p>아래 기물을 원하는 칸에 끌어 놓거나 기물과 칸을 차례로 탭하세요. 기물을 지우개로 끌면 지워져요. ‘백 차례’ 또는 ‘흑 차례’를 고르고 ‘적용’을 누르세요.</p>
      <p>‘기준 저장’ 후 다른 수를 시험하고 ‘복귀’로 돌아오세요. 페이지를 넘기면 수순이 이어지고 다시 방문하면 해당 쪽의 기록이 열립니다.</p>
      <p>‘메모’에서 페이지와 현재 위치에 각각 기록하세요. ‘학습 기록’에서 북마크와 기보, 메모를 다시 열 수 있습니다.</p>
      <p>‘필기’에서 형광펜, 펜, 밑줄과 색을 선택하세요. 지우개로 한 획씩 지우고 완료를 누르면 다시 스크롤할 수 있어요. 원본 PDF는 그대로입니다.</p>
      <p>페이지를 넘기면 체스판을 자동으로 찾아요. PDF의 판이나 초록색 버튼을 누르세요. 판이 여러 개면 미리보기에서 고를 수 있어요. ‘판 인식’에서 자동 감지를 끄거나 직접 영역을 지정할 수 있어요.</p>
      <p>‘원본 보기’로 후보를 비교하고 격자가 어긋나면 ‘영역 다시 선택’에서 판을 드래그하세요. 주황색 칸을 포함한 전체 배치와 차례, 캐슬링을 확인한 뒤 적용하세요. 이전 기보는 ‘기보 분기’에 남아요.</p>
      <p>적용한 판은 배치와 차례를 따로 기억해요. 수정한 기물 모양은 같은 책의 다음 인식에만 참고해요. ‘저장한 판’에서 다시 인식하거나 해당 판의 저장 배치와 보정을 지울 수 있어요.</p>
      <h3>본문 기보 따라 두기</h3>
      <p>먼저 책의 그림과 둘 차례를 맞춘 뒤, 본문에서 밑줄 친 수를 누르세요. ‘기보’에서 시작 위치와 수순을 직접 고를 수도 있어요. 이미지로 된 책은 ‘스캔본 읽기’를 누르고 잘못 읽은 수는 ‘직접 입력 · 수정’에서 고치세요.</p>
      <p>미리보기 중 다음 쪽으로 넘기면 수 번호와 차례가 이어지고 첫 수를 실제로 둘 수 있을 때 본선을 이어서 보여줘요. 후보수가 여러 개면 판 아래에서 하나씩 눌러 비교하세요. 맨 왼쪽 버튼으로 후보수를 두기 직전의 판에 돌아와요.</p>
      <p>화살표로 한 수씩 넘기거나 재생 버튼으로 자동 진행하세요. 위쪽 목록에서 변형 수순을 바꿀 수 있어요. ‘복귀’는 원래 판으로 돌아가고 ‘이어서 두기’는 선택한 수순을 기보에 남겨요.</p>
      <h3>분석과 복습</h3>
      <p>체스판 위 칩 아이콘으로 Stockfish를 실행하고, 목록에 +가 있는 버튼으로 복습 문제를 만드세요. 연습 탭의 ‘내 문제’에서 다시 풀 수 있어요.</p>
      <p>통계에서 날짜를 누르면 그날의 독서, 문제풀이, 오프닝, 복습 기록이 모여요. 기록을 눌러 이어 보거나 아래에서 메모를 찾고 독서 기록을 백업할 수 있어요.</p>
      <ThemeButton text onOpen={close} />
      <InstallHelp {...pwa} />
    </Modal>}
    {modal === 'drive' && <DriveSettings shelf={shelf} close={close} logout={logout} />}
    {notice && !modal && <div className="study-notice warning" role="alert">
      {needsUpdate ? <div>{updateMessage}<button className="open-latest" onClick={openLatest}>최신 버전 열기</button></div> : notice}
      {!storageError && <StudyTool icon={X} label="알림 닫기" onClick={() => shelf.set({ error: '', syncError: '' })} />}
    </div>}
  </BoardThemes>
}
