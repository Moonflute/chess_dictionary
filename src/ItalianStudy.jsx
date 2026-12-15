import Icon from './Icon'
import { moveLabel } from './position'
import { lookup } from './library'

export default function ItalianStudy({ data, study, history, jump, branch, back, open }) {
  const { item, moves, cursor } = study
  const { guide } = data
  const group = guide.lines.filter(line => line.section === item.section)
  const isGame = item.section === 'game'
  const next = moves[cursor]
  const note = item.byStep[cursor] || lookup(data, history).note
  const videos = guide.videos.filter(v => v.line === item.id)
  const choose = line => open(line, line.start)

  return <div className="pane guide">
    <div className="guide-top">
      <button className="link" onClick={back}><Icon name="left" size={14} />사전 목록</button>
      <span className="eco">{item.eco}</span>
    </div>
    <h1>{guide.title}</h1>
    <div className="guide-tabs" role="group" aria-label="이탈리안 학습 방식">
      {guide.sections.map(s => <button key={s.id} aria-pressed={s.id === item.section}
        onClick={() => choose(guide.lines.find(l => l.section === s.id))}>{s.name}</button>)}
    </div>
    {group.length > 1 && <div className="variations" role="group" aria-label="비교할 수순">
      {group.map(line => <button key={line.id} aria-pressed={line.id === item.id}
        onClick={() => choose(line)}>{line.label}</button>)}
    </div>}
    {isGame && <p className="match-title">{item.variation}</p>}
    <h2>{item.summary}</h2>
    <div className="playline">
      {moves.map((m, i) => <button key={i} onClick={() => jump(i + 1)}
        aria-current={cursor === i + 1 ? 'step' : undefined} className={i >= cursor ? 'future' : ''}>
        {i % 2 === 0 && <span>{i / 2 + 1}.</span>}{m}
      </button>)}
    </div>
    <p className="note" aria-live="polite">
      {cursor > 0 && <b>{moveLabel(moves[cursor - 1], cursor - 1)}</b>}
      {cursor === guide.root.length || !cursor ? guide.intro : note}
    </p>
    <div className="study-actions">
      <button className="primary" onClick={() => jump(next ? cursor + 1 : 0)}>
        {next ? '다음 수  ' + moveLabel(next, cursor) : '처음부터 보기'} <Icon name={next ? 'right' : 'reset'} size={15} />
      </button>
      <button className="secondary" onClick={branch}>이 위치에서 두기</button>
    </div>
    {item.stops && <div className="stops">주요 장면
      {item.stops.map(ply => <button key={ply} onClick={() => jump(ply)}>{moveLabel(moves[ply - 1], ply - 1)}</button>)}
    </div>}
    <p className="focus-text">{item.focus}</p>
    {item.white && <section className="plans">
      <h3><i className="stone white" />백의 계획</h3><p>{item.white}</p>
      <h3><i className="stone black" />흑의 계획</h3><p>{item.black}</p>
    </section>}
    {videos.map(video => <a className="link" href={video.url} key={video.url} target="_blank" rel="noreferrer">
      {video.channel} · {video.title} — {video.point} <Icon name="external" size={14} />
    </a>)}
    <div className="reading">
      {item.sources.map(key => <a key={key} href={guide.references[key].url} target="_blank" rel="noreferrer">
        {guide.references[key].title} <Icon name="external" size={13} />
      </a>)}
    </div>
    {isGame && <p className="credit">Lichess 중계 기보 1~12수 발췌 · 시계와 주석 제거, SAN 정리 ·
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer"> CC BY-SA 4.0</a></p>}
  </div>
}
