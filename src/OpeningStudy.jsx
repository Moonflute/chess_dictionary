import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon'
import Lectures from './Lectures'
import { moveLabel, notation } from './position'
import { displayName, guideOpenings, lookup, matchPgn, search, searchIndex, sicilianBranch, studyGame } from './library'

function VariationPicker({ group, item, choose }) {
  if (group.length < 2) return null
  if (group.length <= 6) return <div className="variations" role="group" aria-label="비교할 수순">
    {group.map(line => <button key={line.id} aria-pressed={line.id === item.id}
      onClick={() => choose(line)}>{line.label}</button>)}
  </div>
  const branches = new Map()
  for (const line of group) {
    const label = item.family === 'sicilian' ? sicilianBranch(line) : '대표 변형'
    if (!branches.has(label)) branches.set(label, [])
    branches.get(label).push(line)
  }
  return <label className="variation-picker">변형 {group.length}개
    <select value={item.id} onChange={e => choose(group.find(l => l.id === e.target.value))}>
      {Array.from(branches, ([name, lines]) => <optgroup label={name} key={name}>
        {lines.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
      </optgroup>)}
    </select>
  </label>
}

function OpeningBook({ openings, guide, browse }) {
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const [branch, setBranch] = useState('')
  const [limit, setLimit] = useState(10)
  const rows = useMemo(() => guideOpenings(openings, guide), [openings, guide])
  const index = useMemo(() => expanded ? searchIndex({ lessons: [], openings: rows }) : [], [expanded, rows])
  const matches = search(index, query).filter(row => !branch || sicilianBranch(row) === branch)
  if (!rows.length) return null
  return <details className="opening-book" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{guide.shortTitle} 사전 수순 {rows.length}개</summary>
    <p className="muted">Lichess 수순을 보드에서 재생합니다. 해설이 있는 국면에서는 수의 의미도 볼 수 있습니다.</p>
    {guide.id === 'sicilian' && <label className="variation-picker">첫 분기
      <select value={branch} onChange={e => { setBranch(e.target.value); setLimit(10) }}>
        <option value="">전체</option>
        {Array.from(new Set(rows.map(sicilianBranch)), name => <option key={name}>{name}</option>)}
      </select>
    </label>}
    <div className="search">
      <Icon name="search" />
      <input type="search" aria-label="계열 안에서 수순 검색" placeholder="변형 이름, ECO 코드 또는 수순"
        value={query} onChange={e => { setQuery(e.target.value); setLimit(10) }} />
    </div>
    <p className="muted" role="status">검색 결과 {matches.length}개</p>
    {matches.slice(0, limit).map(row => <button className="list-row" key={row.moves.join(' ')} onClick={() => browse(row)}>
      <span className="eco">{row.eco}</span>
      <span className="choice-body"><strong>{displayName(row)}</strong>
        <small className="moves">{notation(row.moves)}</small></span>
      <Icon name="right" />
    </button>)}
    {matches.length > limit && <button className="more" onClick={() => setLimit(limit + 10)}>더 보기 <Icon name="down" /></button>}
  </details>
}

export default function OpeningStudy({ data, study, history, jump, branch, back, open, practice, record, save }) {
  const { item, moves, cursor } = study
  const guide = data.guides.find(g => g.id === item.family)
  const group = guide.lines.filter(line => line.section === item.section)
  const isGame = item.section === 'game'
  const follow = studyGame(guide, item)
  const atRoot = cursor === guide.root.length && guide.root.every((m, i) => moves[i] === m)
  const next = moves[cursor]
  const note = item.byStep[cursor] || (item.match && cursor > item.annotated ? null : lookup(data, history).note)
  const nextNote = item.match && cursor >= item.annotated &&
    Object.keys(item.byStep).map(Number).find(ply => ply > cursor)
  const choose = line => open(line, line.start)
  const score = useRef(null)

  // Keep the current move in view without scrolling the page or the board.
  useLayoutEffect(() => {
    if (!item.match) return
    const list = score.current
    const active = list.querySelector('[aria-current]')
    if (!active) list.scrollTop = 0
    else if (active.offsetTop < list.scrollTop || active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = active.offsetTop - (list.clientHeight - active.offsetHeight) / 2
    }
  }, [cursor, item.match])

  return <div className="pane guide">
    <div className="guide-top">
      <button className="link" onClick={back}><Icon name="left" size={14} />사전 목록</button>
      <span className="eco">{item.eco}</span>
    </div>
    <div className="study-title">
      <h1>{guide.title}</h1>
      <button className="secondary" aria-pressed={!!record?.saved} onClick={() => save({ ...record, saved: !record?.saved })}>
        {record?.saved ? '저장됨' : '수순 저장'}
      </button>
    </div>
    <div className="guide-tabs" role="group" aria-label={guide.shortTitle + ' 학습 방식'}>
      {guide.sections.map(s => <button key={s.id} aria-pressed={s.id === item.section}
        onClick={() => {
          if (s.id === item.section) return
          if (s.id === 'game' && follow) return open(follow.game, follow.ply)
          const linked = s.id === 'routes' && guide.lines.find(l => l.id === item.follows)
          choose(linked || guide.lines.find(l => l.section === s.id))
        }}>{s.name}</button>)}
    </div>
    <VariationPicker group={group} item={item} choose={choose} />
    {isGame && <p className="match-title">{item.variation}
      {item.match && <span> · {item.match.result} · {Math.ceil(moves.length / 2)}수</span>}</p>}
    <h2>{item.summary}</h2>
    {item.match && <div className="game-info">
      <span>{item.annotated / 2}수까지 수별 해설 · 이후 주요 장면 해설</span>
      <a download={item.record + '.pgn'} href={'data:application/x-chess-pgn;charset=utf-8,' + encodeURIComponent(matchPgn(item))}>
        전체 PGN 저장</a>
    </div>}
    <div ref={score} className={'playline' + (item.match ? ' full-game' : '')}>
      {moves.map((m, i) => <button key={i} onClick={() => jump(i + 1)}
        aria-current={cursor === i + 1 ? 'step' : undefined} className={i >= cursor ? 'future' : ''}>
        {i % 2 === 0 && <span>{i / 2 + 1}.</span>}{m}
      </button>)}
    </div>
    <p className="note" aria-live="polite">
      {cursor > 0 && <b>{moveLabel(moves[cursor - 1], cursor - 1)}</b>}
      {!cursor ? '첫 수부터 기보를 따라가거나 위 수순에서 원하는 장면을 선택하세요.'
        : atRoot ? guide.intro : note}
      {nextNote && <button className="next-note" onClick={() => jump(nextNote)}>
        다음 해설 {moveLabel(moves[nextNote - 1], nextNote - 1)}로 이동 <Icon name="right" size={14} />
      </button>}
    </p>
    <div className="study-actions">
      <button className="primary" onClick={() => jump(next ? cursor + 1 : 0)}>
        {next ? '다음 수  ' + moveLabel(next, cursor) : '처음부터 보기'} <Icon name={next ? 'right' : 'reset'} size={15} />
      </button>
      <button className="secondary" onClick={branch}>이 위치에서 두기</button>
      <button className="secondary" onClick={practice}>수순 연습</button>
    </div>
    {record?.rounds > 0 && <p className="muted study-result">연습 {record.rounds}회 · 최근 정답 {record.correct}/{record.total}
      {!!record.missed.length && ' · 다시 볼 수 ' + record.missed.length + '개'}</p>}
    {item.stops && <div className="stops">주요 장면
      {item.stops.map(ply => <button key={ply} onClick={() => jump(ply)}>{moveLabel(moves[ply - 1], ply - 1)}</button>)}
    </div>}
    {follow && <button className="link" onClick={() => open(follow.game, follow.ply)}>
      {follow.game.label} 실전 {moveLabel(moves[follow.ply - 1], follow.ply - 1)}부터 보기 <Icon name="right" size={14} />
    </button>}
    {item.samePosition?.map(id => {
      const other = group.find(l => l.id === id)
      return <div key={id}><button className="link" onClick={() => open(other, other.moves.length)}>
        {other.label}에서 같은 국면에 도달하는 수순 보기 <Icon name="right" size={14} />
      </button></div>
    })}
    {item.focus && <p className="focus-text">{item.focus}</p>}
    {item.white && <section className="plans">
      <h3><i className="stone white" />백의 계획</h3><p>{item.white}</p>
      <h3><i className="stone black" />흑의 계획</h3><p>{item.black}</p>
    </section>}
    <Lectures videos={data.videos} family={guide.id} title={guide.shortTitle} line={item} />
    <OpeningBook openings={data.openings} guide={guide} browse={row => open(row, 0, study)} />
    <div className="reading">
      {item.sources.map(key => <a key={key} href={data.references[key].url} target="_blank" rel="noreferrer">
        {data.references[key].title} <Icon name="external" size={13} />
      </a>)}
    </div>
    {item.credit && <p className="credit">{item.credit}
      {item.license && <> · <a href={item.licenseUrl} target="_blank" rel="noreferrer">{item.license}</a></>}
    </p>}
  </div>
}
