import { useState } from 'react'
import { ChevronRight, ExternalLink, Play, Search } from 'lucide-react'
import { notation } from './position'

export default function StudyHub({ data, practice, startPractice, progress, retry }) {
  const [family, choose] = useState('')
  const [query, search] = useState('')
  const [filter, setFilter] = useState('all')
  const lines = data.guides.flatMap(g => g.lines)
  const byId = new Map(lines.map(line => [line.id, line]))
  const chapters = data.videos.map(video => {
    const line = byId.get(video.line)
    return { ...video, family: video.family || line?.family, label: line?.label }
  })
  const items = (practice ? lines : chapters).filter(item => {
    if (family && item.family !== family) return false
    if (filter === 'missed' && !progress[item.id]?.missed?.length) return false
    if (filter === 'saved' && !progress[item.id]?.saved) return false
    const guide = data.guides.find(g => g.id === item.family)
    return [guide?.title, item.label, item.title, item.channel, item.point, item.eco, item.moves && notation(item.moves)]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })
  return <div className="library-view"><div className="shelf-content hub">
    <h1>{practice ? '수순 연습' : '오프닝 강의'}</h1>
    <div className="hub-filters">
      <select value={family} aria-label="오프닝 계열" onChange={e => choose(e.target.value)}>
        <option value="">전체 오프닝</option>
        {data.guides.map(g => <option key={g.id} value={g.id}>{g.shortTitle}</option>)}
      </select>
      {practice && <select aria-label="연습 유형" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">전체 수순</option><option value="saved">저장한 수순</option><option value="missed">다시 풀기</option>
      </select>}
      <div className="shelf-search"><Search size={17} /><input type="search" aria-label="검색"
        placeholder={practice ? '수순이나 이름 검색' : '강의나 채널 검색'} value={query} onChange={e => search(e.target.value)} /></div>
    </div>
    <p>{items.length}개 {practice ? '수순' : '강의 구간 · YouTube에서 열립니다.'}</p>
    <div className="hub-list">
      {items.map((item, i) => {
        const heading = data.guides.find(g => g.id === item.family)?.shortTitle
        return practice ? <button key={item.id} onClick={() => filter === 'missed' ? retry(item) : startPractice(item)}>
          <small>{heading} · {item.eco} {progress[item.id]?.rounds ? ' · ' + progress[item.id].rounds + '회 연습' : ''}</small>
          <strong>{item.label}</strong>
          <span>{notation(item.moves.slice(0, 10))}</span>
          <ChevronRight size={18} />
        </button> : <a href={item.url} key={i} target="_blank" rel="noreferrer">
          <small><Play size={13} />{heading} · {item.channel}
            {item.start > 0 && ' · ' + Math.floor(item.start / 60) + ':' + String(item.start % 60).padStart(2, '0')}</small><strong>{item.title}</strong>
          <span>{item.point}</span><ExternalLink size={16} />
        </a>
      })}
    </div>
    {!items.length && <p className="shelf-empty">조건에 맞는 항목이 없습니다.</p>}
  </div></div>
}
