import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Chess, SQUARES } from 'chess.js'
import Icon from '../Icon.jsx'
import { play, positionKey, replay, seek } from '../position.js'
import { attacks, credits, describe, destination, landscapes, loadScore, names, portals, timeline } from './score.js'
import { levels, mazeBoard, mazeStart, mazeStep } from './maze.js'
import { createStage } from './stage.js'
import { soundscape } from './sound.js'
import { gateColors } from './effects.js'
import './World.css'

const modes = [
  ['walk', 'compass', '산책'], ['doors', 'gate', '멀티버스'], ['maze', 'maze', '레이저 미로'],
]
if (import.meta.env.DEV) modes.push(['film', 'film', '기보 영화'])
const example = { moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'.split(' '), cursor: 0, title: '스콜라 메이트', result: '1-0' }
const forks = { moves: 'e4 e5 Nf3 Nc6'.split(' '), cursor: 4, title: '세 갈래 길' }

function tool(name, title, onClick, disabled = false) {
  return <button type="button" onClick={onClick} disabled={disabled} aria-label={title} title={title}><Icon name={name} /></button>
}

function ScorePicker({ data, load, restore, saved, save, close }) {
  const [pgn, setPgn] = useState('')
  const [error, fail] = useState('')
  function parse(text) {
    try {
      const score = loadScore(text)
      save(score)
      load(score)
    } catch (e) { fail(e.message) }
  }
  return <section className="wg-sheet" aria-label="기보 선택">
    <div className="wg-heading"><h2>기보 선택</h2>{tool('close', '기보 선택 닫기', close)}</div>
    <button className="wg-row" onClick={restore}>입장할 때의 기보로 돌아가기 <Icon name="reset" /></button>
    <button className="wg-row" onClick={() => load(example)}>스콜라 메이트 · 짧은 예시 <Icon name="play" /></button>
    {saved && <button className="wg-row" onClick={() => load(saved)}>최근 PGN · {saved.title}<Icon name="play" /></button>}
    <label>사전 속 실전 대국
      <select value="" onChange={e => {
        const guide = data.guides.find(g => g.lines.some(l => l.id === e.target.value))
        const line = guide.lines.find(l => l.id === e.target.value)
        load({ moves: line.moves, cursor: 0, title: guide.title + ' · ' + line.label, result: line.match?.result })
      }}>
        <option value="" disabled>대국을 고르세요</option>
        {data.guides.map(g => <optgroup key={g.id} label={g.title}>
          {g.lines.filter(l => l.section === 'game').map(l =>
            <option key={l.id} value={l.id}>{l.variation}</option>)}
        </optgroup>)}
      </select>
    </label>
    <label>PGN 붙여넣기
      <textarea value={pgn} onChange={e => { setPgn(e.target.value); fail('') }} spellCheck={false}
        placeholder="1. e4 e5 2. Nf3 Nc6 3. Bc4" />
    </label>
    <div className="wg-between">
      <label className="wg-file">파일 열기<input type="file" accept=".pgn,.txt" onChange={async e => {
        const file = e.target.files[0]
        if (!file) return
        e.target.value = ''
        if (file.size > 256000) return fail('한 대국의 기보만 선택하세요.')
        try { parse(await file.text()) } catch { fail('파일을 읽지 못했습니다.') }
      }} /></label>
      <button className="wg-action" disabled={!pgn.trim()} onClick={() => parse(pgn)}>기보 불러오기</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <p>기본 배치로 시작하는 한 대국의 본선을 재생합니다. 기보는 이 창에서만 사용합니다.</p>
  </section>
}

function Guide({ close, hide }) {
  return <section className="wg-sheet" aria-label="체스판 속으로 조작법">
    <div className="wg-heading"><h2>체스판 속으로</h2>{tool('close', '조작법 닫기', close)}</div>
    <h3>산책</h3>
    <p>WASD나 왼쪽 아래 원으로 걸어요. 화면을 끌거나 방향키로 시선을 돌리세요. 판 전체를 볼 때는 휠로 확대할 수 있어요.</p>
    <p>기물을 누르면 그 기물의 눈높이에서 공격 칸을 봅니다. ‘공격 범위’는 양쪽 기물 중 고른 진영이 지키는 칸도 표시해요.</p>
    <h3>멀티버스</h3>
    <p>문으로 걸어가거나 후보를 누르면 다음 수가 펼쳐져요. ‘세 갈래 길’은 이탈리안·루이 로페즈·스카치가 갈라지는 국면으로 이동해요.</p>
    <h3>레이저 미로</h3>
    <p>별도의 퍼즐판에서 금빛 구슬을 초록 보석까지 옮기세요. 붉은 칸과 기물에 닿으면 출발점으로 돌아와요. 주황색은 다음 순찰에서 위험한 칸이에요.</p>
    <h3>기보 재생과 소리</h3>
    <p>산책에서 아래의 ‘기보’를 눌러 재생할 대국을 고르세요. 오르골은 기물마다 다른 악기로 도착 칸을 연주해요. 공간 음향은 헤드폰으로 들으면 방향이 더 잘 느껴져요. 소리만 듣는 중에는 화면을 누르면 돌아와요.</p>
    <p>Esc로 닫으면 입장할 때의 기보와 해설로 돌아갑니다.</p>
    <button className="wg-row" onClick={hide}>조작부 숨기기<Icon name="hide" /></button>
  </section>
}

function Stick({ stage }) {
  const [thumb, setThumb] = useState([0, 0])
  function position(e) {
    const el = e.currentTarget
    if (!el.hasPointerCapture(e.pointerId)) return
    const rect = el.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width * 2 - 1
    const y = (e.clientY - rect.top) / rect.height * 2 - 1
    const magnitude = Math.max(1, Math.hypot(x, y))
    const pos = [x / magnitude, y / magnitude]
    stage.current?.stick(...pos)
    setThumb(pos)
  }
  return <div className="wg-stick" title="끌어서 걷기" onPointerDown={e => {
    e.currentTarget.setPointerCapture(e.pointerId)
    position(e)
  }} onPointerMove={position} onLostPointerCapture={() => {
    stage.current?.stick(0, 0)
    setThumb([0, 0])
  }}><i style={{ transform: 'translate(' + thumb[0] * 85 + '%, ' + thumb[1] * 85 + '%)' }} /></div>
}

function MazeHUD({ maze, scene, step, reset, view, toggle }) {
  const { level, won, square, steps, message } = maze
  const puzzle = levels[level]
  return <>
    <div className="wg-maze-top wg-glass">
      <b>{level + 1} / {levels.length} {puzzle.title}</b>
      <span>구슬 {square} → 보석 {puzzle.goal} · {steps}걸음</span>
      <button onClick={toggle}><Icon name="eye" />{view === 'orbit' ? '1인칭' : '판 전체'}</button>
      {tool('reset', '미로 다시 시작', () => reset(level))}
    </div>
    {view === 'ground' && <div className="wg-map" aria-label="미로 지도">
      {SQUARES.map(s => <i key={s} className={s === square ? 'here' : s === puzzle.goal ? 'goal' :
        scene.blocked.includes(s) ? 'danger' : scene.warning.includes(s) ? 'warning' : ''} />)}
    </div>}
    <div className="wg-arrows">
      {[[-8, '위'], [-1, '왼쪽'], [8, '아래'], [1, '오른쪽']].map(([d, label], i) =>
        <button key={d} aria-label={label + ' 한 칸'} onClick={() => step(d)} style={{ transform: 'rotate(' + [-90, 180, 90, 0][i] + 'deg)' }}>
          <Icon name="arrow" size={22} /></button>)}
    </div>
    <div className="wg-maze-hint wg-glass" role="status">{won
      ? <><b>도착! {steps}걸음</b><button className="wg-action" onClick={() => reset((level + 1) % levels.length)}>
        {level === levels.length - 1 ? '첫 미로로' : '다음 미로'}<Icon name="right" /></button></>
      : message || (puzzle.patrol ? '빨강은 지금, 주황은 다음 순찰의 위험 칸이에요. 둘 다 피하세요.'
        : '화살표로 빨간 칸과 기물을 피해 초록 보석까지 가세요.')}</div>
  </>
}

function Transport({ line, frame, playing, toggle, jump, speed, setSpeed, pick }) {
  const { cursor, moves } = line
  const total = moves.length
  const label = playing ? '일시정지' : !total ? '예시 재생' : cursor === total ? '처음부터 재생' : '재생'
  return <div className="wg-transport wg-glass">
    <button className="wg-pick" onClick={pick} aria-label="기보 선택"><Icon name="book" size={16} />기보<Icon name="down" size={13} /></button>
    <div className="wg-player">
      {tool('left', '한 수 전', () => jump(cursor - 1), !cursor)}
      <button className="wg-action wg-play" aria-label={label} title={label} onClick={toggle}>
        <Icon name={playing ? 'pause' : 'play'} size={18} />{!total && '예시'}
      </button>
      {tool('right', '한 수 후', () => jump(cursor + 1), cursor === total)}
    </div>
    <div className="wg-time">
      <div><b>{frame.label}</b><span>{cursor} / {total}</span></div>
      <input aria-label="재생 위치" type="range" min="0" max={total} value={cursor} disabled={!total}
        onChange={e => jump(+e.target.value)} />
    </div>
    <select aria-label="재생 속도" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
      {[.5, 1, 1.5, 2, 3].map(v => <option key={v} value={v}>{v}×</option>)}
    </select>
  </div>
}

function DoorHUD({ all, page, turnPage, enter, undo, cursor, demo, name }) {
  const visible = all.slice(page * 3, page * 3 + 3)
  return <div className="wg-portals">
    <div className="wg-choices">
      {visible.map((c, i) => <button key={c.uci} style={{ '--door': gateColors[i] }}
        title={c.note || c.title} onClick={() => enter(i)}>
        <b>{c.san}</b><span>{c.title || '후속 수순'}</span><small>{landscapes[c.theme]}</small>
      </button>)}
    </div>
    <div className="wg-door-row wg-glass">
      <button disabled={!cursor} onClick={undo}><Icon name="left" />한 수 전</button>
      <button onClick={demo}>세 갈래 길</button>
      {all.length > 3 && <button onClick={() => turnPage((page + 1) % Math.ceil(all.length / 3))}>
        다른 문 {page + 1}/{Math.ceil(all.length / 3)}<Icon name="right" /></button>}
    </div>
    <div className="wg-door-label"><strong>{name}</strong>
      <span>{visible.length ? '문으로 걸어가거나 아래에서 다음 수를 고르세요.' : '이 국면에 이어지는 사전 수순이 없어요.'}</span>
    </div>
  </div>
}

function FilmTitle({ line, history, frame, finished, replay }) {
  const summary = credits(history)
  const result = frame.mate ? (frame.turn === 'b' ? '백 승리' : '흑 승리') :
    ({ '1-0': '백 승리', '0-1': '흑 승리', '1/2-1/2': '무승부' })[line.result] || (frame.draw ? '무승부' : '기보 끝')
  return <>
    <div className="wg-film-title">
      <span>{line.title}</span>
      <strong>{frame.mate ? '체크메이트' : frame.check ? '체크' : frame.move?.captured
        ? names[frame.move.piece] + '의 포획' : frame.name}</strong>
    </div>
    {finished && <div className="wg-credits">
      <span>{line.title}</span><strong>{result}</strong>
      <p>{Math.ceil(history.length / 2)}수 · 포획 {summary.captures}회 · 체크 {summary.checks}회</p>
      <p>가장 자주 움직인 기물은 {summary.piece} · {summary.count}회</p>
      <button onClick={replay}><Icon name="reset" />다시 상영</button>
    </div>}
  </>
}

export default function World({ data, initial, orientation }) {
  const canvas = useRef(null)
  const stage = useRef(null)
  const audio = useRef(null)
  const [source] = useState(() => ({ moves: initial.moves, cursor: initial.cursor,
    title: initial.item?.variation || initial.item?.name || '내 기보', result: initial.item?.match?.result }))
  const [line, setLine] = useState(source)
  const [saved, setSaved] = useState(null)
  const [mode, setMode] = useState('walk')
  const [theme, setTheme] = useState('grove')
  const [view, setView] = useState('ground')
  const [selected, select] = useState(null)
  const [side, showSide] = useState('')
  const [reset, recenter] = useState(0)
  const [panel, setPanel] = useState('')
  const [page, turnPage] = useState(0)
  const [maze, setMaze] = useState(mazeStart)
  const [playing, setPlaying] = useState(false)
  const [finished, finish] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [dark, setDark] = useState(false)
  const [mix, setMix] = useState({ music: false, spatial: false, volume: .58 })
  const [quiet, hide] = useState(false)
  const [problem, setProblem] = useState('')
  const [unavailable, fail] = useState(false)
  const isWalk = mode === 'walk'
  const isFilm = import.meta.env.DEV && mode === 'film'
  const isMaze = mode === 'maze'
  const isDoors = mode === 'doors'
  const { moves, cursor } = line
  const history = useMemo(() => timeline(moves), [moves])
  const move = history[cursor - 1]
  const game = useMemo(() => new Chess(move?.after), [move])
  const book = useMemo(() => describe(data, game, move, cursor), [data, game, cursor, move])
  const mazeScene = useMemo(() => {
    if (!isMaze) return null
    const now = mazeBoard(maze.level, maze.steps)
    const next = mazeBoard(maze.level, maze.steps + 1)
    return { ...now, warning: next.blocked.filter(s => !now.blocked.includes(s)), mate: false }
  }, [isMaze, maze])
  const range = useMemo(() => {
    if (isMaze) return mazeScene.beams
    if (!isWalk) return null
    if (selected && game.get(selected)) return attacks(game, game.get(selected).color, selected)
    return side ? attacks(game, side) : null
  }, [isMaze, mazeScene, isWalk, game, selected, side])
  const all = useMemo(() => isDoors ? portals(data, replay(moves, cursor)) : [], [data, isDoors, moves, cursor])
  const options = useMemo(() => all.slice(page * 3, page * 3 + 3), [page, all])

  function camera(next, square = null) {
    setView(next)
    select(square)
    recenter(n => n + 1)
  }
  function navigate(next) {
    setMode(next)
    setPlaying(false)
    setPanel('')
    turnPage(0)
    finish(false)
    showSide('')
    camera(next === 'maze' ? 'orbit' : 'ground')
    if (import.meta.env.DEV && next === 'film' && cursor === moves.length) {
      setLine(moves.length ? seek(line, 0) : example)
    }
  }
  function load(score) {
    setPlaying(false)
    setLine(score)
    turnPage(0)
    setPanel('')
    finish(false)
    if (selected) camera('ground')
  }
  function jump(to) {
    load(seek(line, to))
    if (isDoors && to >= 0) {
      setTheme(to ? destination(data, positionKey(history[to - 1].after)) : 'grove')
    }
  }
  function toggle() {
    if (selected) camera('ground')
    if (!playing && cursor === moves.length) setLine(moves.length ? seek(line, 0) : example)
    finish(false)
    setPlaying(!playing)
  }
  function enter(i) {
    const choice = options[i]
    if (!choice) return
    const next = play(line, choice.san)
    setTheme(choice.theme)
    setLine(next.moves === moves ? next : { ...next, title: '멀티버스' })
    turnPage(0)
    audio.current?.chime(true)
  }
  function step(direction) {
    const next = mazeStep(maze, direction)
    if (next === maze) return
    setMaze(next)
    if (next.message || next.won) audio.current?.chime(next.won)
  }
  function configure(change) {
    try {
      const next = { ...mix, ...change }
      if (!audio.current) {
        audio.current = soundscape()
        stage.current?.sound(audio.current)
      }
      audio.current.set(next)
      setMix(next)
      return true
    } catch {
      setProblem('이 브라우저에서 소리를 켤 수 없습니다.')
      return false
    }
  }
  function listenOnly() {
    if (!configure({ spatial: true, volume: mix.volume || .58 })) return
    if (!playing) toggle()
    setDark(true)
  }

  const onGate = useEffectEvent(enter)
  const onToggle = useEffectEvent(toggle)
  const sync = useEffectEvent(() => stage.current?.set({
    mode, view, theme, selected, reset, orientation, frame: mazeScene || book, maze, range,
    warning: mazeScene?.warning, options, speed, dark, panel, playing,
  }))
  const onStep = useEffectEvent(step)
  const onChoose = useEffectEvent(square => {
    setPlaying(false)
    showSide('')
    camera('piece', square)
  })
  useEffect(() => {
    // Defer expensive GPU allocation until after React's development mount check.
    const request = requestAnimationFrame(() => {
      try {
        stage.current = createStage(canvas.current, {
          enter: onGate, choose: onChoose, step: onStep,
          pause: () => setPlaying(false), lost: () => { setPlaying(false); fail(true) },
        })
        sync()
        if (audio.current) stage.current.sound(audio.current)
      } catch (error) {
        console.error(error)
        fail(true)
      }
    })
    return () => {
      cancelAnimationFrame(request)
      stage.current?.destroy()
      stage.current = null
      audio.current?.close()
      audio.current = null
    }
  }, [])
  useEffect(() => { sync() })

  useEffect(() => {
    if (!playing) return
    const end = cursor === moves.length
    const delay = end && book.mate ? 2200 : (isFilm ? move?.captured || book.check ? 2200 : 1540 : 1190) / speed
    const timer = setTimeout(() => {
      if (end) {
        setPlaying(false)
        finish(true)
        setDark(false)
      } else setLine(current => seek(current, current.cursor + 1))
    }, delay)
    return () => clearTimeout(timer)
  }, [playing, cursor, moves.length, speed, isFilm, book, move])

  useEffect(() => {
    function key(e) {
      if (e.key === 'Escape' && (panel || dark || quiet)) {
        e.preventDefault()
        setPanel('')
        setDark(false)
        hide(false)
      } else if (e.code === 'Space' && (dark || e.target === canvas.current) && !isDoors && !isMaze && !panel) {
        e.preventDefault()
        if (!e.repeat) onToggle()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [panel, dark, quiet, isMaze, isDoors])

  if (unavailable) return <div className="world-loading" role="alert">
    <div>3D 체스판을 열 수 없습니다. WebGL 2를 지원하는 브라우저에서 하드웨어 가속을 확인해 주세요.</div>
  </div>
  const active = selected && game.get(selected)
  return <div className={'wg wg-' + mode + (book.check && !isMaze ? ' wg-check' : '')}>
    <canvas ref={canvas} tabIndex={0} aria-label="3D 체스판. 화면을 끌어 시점을 바꾸세요." />
    <div className="wg-shade" />
    {!quiet && !dark && !panel && <>
      <div role="group" aria-label="체스판 속으로 모드" className="wg-tabs wg-glass">
        {modes.map(([id, icon, name]) => <button key={id} aria-pressed={mode === id}
          onClick={() => navigate(id)}><Icon name={icon} size={17} />{name}</button>)}
      </div>
      <div className="wg-tools wg-glass">
        {tool('hide', '조작부 숨기기', () => hide(true))}
        {tool('help', '조작법', () => { setPlaying(false); setPanel('guide') })}
      </div>
      <div className="wg-env wg-glass">
        <Icon name="moon" size={17} />
        <select aria-label="산책 배경" value={theme} onChange={e => setTheme(e.target.value)}>
          {Object.entries(landscapes).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
      </div>
      <div className="wg-audio wg-glass">
        <button aria-pressed={mix.music} onClick={() => configure({ music: !mix.music })}><Icon name="music" size={17} />오르골</button>
        <button aria-pressed={mix.spatial} onClick={() => configure({ spatial: !mix.spatial })}><Icon name="sound" size={17} />공간 음향</button>
        {(mix.music || mix.spatial) && <input type="range" aria-label="음량" min={0} max={1} step={.01} value={mix.volume}
          onChange={e => configure({ volume: +e.target.value })} />}
        {(isWalk || isFilm) && <button onClick={listenOnly} title="화면을 어둡게 하고 재생">소리만</button>}
      </div>
      {problem && <button className="wg-problem wg-glass" onClick={() => setProblem('')}>{problem} ×</button>}
      {isWalk && <>
        <div className="wg-locator">
          <b>{active ? selected + ' · ' + (active.color === 'w' ? '백 ' : '흑 ') + names[active.type] + ' 시점' : book.name}</b>
          <span>{active ? '공격·수비 ' + range.squares.join(' · ') :
            view === 'orbit' ? '끌어서 회전 · 기물을 눌러 시점 전환' : 'WASD로 걷기 · 끌어서 둘러보기 · 기물을 눌러 보기'}</span>
        </div>
        <div className="wg-views wg-glass">
          <button aria-pressed={view === 'ground'} onClick={() => camera('ground')}>걷기</button>
          <button aria-pressed={view === 'orbit'} onClick={() => camera('orbit')}>판 전체</button>
          <select aria-label="공격 범위" value={side} onChange={e => {
            if (selected) camera('orbit')
            showSide(e.target.value)
          }}>
            <option value="">공격 범위</option><option value="w">백의 공격</option><option value="b">흑의 공격</option>
          </select>
        </div>
      </>}
      {(isWalk || isDoors) && view === 'ground' && <Stick stage={stage} />}
      {isDoors && <DoorHUD all={all} page={page} turnPage={turnPage} enter={enter} undo={() => jump(cursor - 1)}
        cursor={cursor} demo={() => { load(forks); setTheme('grove'); camera('ground') }}
        name={(cursor && book.label !== book.name ? book.label + ' · ' : '') + book.name} />}
      {isMaze && <MazeHUD maze={maze} scene={mazeScene} reset={n => setMaze(mazeStart(n))} step={step} view={view}
        toggle={() => camera(view === 'orbit' ? 'ground' : 'orbit')} />}
      {isFilm && <FilmTitle line={line} frame={book} history={history} finished={finished} replay={toggle} />}
      {(isWalk || isFilm) && <Transport line={line} frame={book} playing={playing} toggle={toggle}
        jump={jump} speed={speed} setSpeed={setSpeed} pick={() => { setPlaying(false); setPanel('pgn') }} />}
    </>}
    {quiet && <button className="wg-restore wg-glass" aria-label="조작부 보기" onClick={() => hide(false)}><Icon name="eye" /></button>}
    {panel && <div className="wg-scrim" onClick={e => { if (e.target === e.currentTarget) setPanel('') }}>
      {panel === 'guide' ? <Guide close={() => setPanel('')} hide={() => { setPanel(''); hide(true) }} /> :
        <ScorePicker data={data} saved={saved} save={setSaved} close={() => setPanel('')} restore={() => load(source)} load={load} />}
    </div>}
    {dark && <button className="wg-dark" onClick={() => setDark(false)} aria-label="화면으로 돌아가기">
      <span>소리만 듣는 중 · 화면을 누르면 돌아옵니다</span>
    </button>}
  </div>
}
