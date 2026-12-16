import { useLayoutEffect, useRef } from 'react'
import Icon from './Icon'
import { moveLabel } from './position'
import { lookup, matchPgn } from './library'

export default function OpeningStudy({ data, study, history, jump, branch, back, open, practice, record, save }) {
  const { item, moves, cursor } = study
  const guide = data.guides.find(g => g.id === item.family)
  const group = guide.lines.filter(line => line.section === item.section)
  const isGame = item.section === 'game'
  const follow = guide.lines.find(line => line.follows === item.id)
  const next = moves[cursor]
  const note = item.byStep[cursor] || (item.match && cursor > item.annotated ? null : lookup(data, history).note)
  const nextNote = item.match && cursor >= item.annotated &&
    Object.keys(item.byStep).map(Number).find(ply => ply > cursor)
  const videos = data.videos.filter(v => v.line === item.id || v.family === item.family)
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
        onClick={() => choose(guide.lines.find(l => l.section === s.id))}>{s.name}</button>)}
    </div>
    {group.length > 1 && <div className="variations" role="group" aria-label="비교할 수순">
      {group.map(line => <button key={line.id} aria-pressed={line.id === item.id}
        onClick={() => choose(line)}>{line.label}</button>)}
    </div>}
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
        : cursor === item.rootPly ? guide.intro : note}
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
    {follow && <button className="link" onClick={() => open(follow, follow.shared ?? moves.length)}>
      {follow.label} 실전{follow.shared ? ' ' + moveLabel(moves[follow.shared - 1], follow.shared - 1) + '부터 보기' : '에서 이어 보기'} <Icon name="right" size={14} />
    </button>}
    <p className="focus-text">{item.focus}</p>
    {item.white && <section className="plans">
      <h3><i className="stone white" />백의 계획</h3><p>{item.white}</p>
      <h3><i className="stone black" />흑의 계획</h3><p>{item.black}</p>
    </section>}
    {!!videos.length && <details className="lectures">
      <summary>유튜브 강의 {videos.length}편</summary>
      {videos.map(video => <a key={video.url} href={video.url} target="_blank" rel="noreferrer">
        <small>{video.channel} · {video.line ? item.label : guide.shortTitle + ' 개요'}
          {video.start != null && ' · ' + Math.floor(video.start / 60) + ':' + String(video.start % 60).padStart(2, '0')}</small>
        <strong>{video.title} <Icon name="external" size={14} /></strong>
        <span>{video.point}</span>
      </a>)}
    </details>}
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
