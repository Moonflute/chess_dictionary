const fmt = n => n.toLocaleString('ko-KR')
const percent = (part, total) => part * 100 / total < 0.1 && part > 0 ? '0.1% 미만' :
  (100 * part / total).toFixed(1) + '%'

export function SampleFilter({ data, band, setBand, sample, available }) {
  if (!available && band === 'book') return null
  return <div className="sample-filter">
    <select aria-label="후보 수 정렬과 실전 레이팅" value={band} onChange={e => setBand(e.target.value)}>
      <option value="book">사전 순서</option>
      <option value="all">실전 빈도 · 전체</option>
      <option value="0">실전 · 1200 미만</option>
      <option value="1">실전 · 1200~1599</option>
      <option value="2">실전 · 1600~1999</option>
      <option value="3">실전 · 2000 이상</option>
    </select>
    {band !== 'book' && (sample ?
      <details className="method">
        <summary>리체스 래피드 · 2025년 9월 표본 {fmt(sample.total)}판</summary>
        <p>2025년 9월 중 12개 시간 구간에서 뽑은 일반 레이팅 래피드 {fmt(data.totals.accepted)}판 중 이 국면에 도달해 다음 수를 둔 대국입니다. 월 전체와 비율이 다를 수 있습니다.</p>
        <p>첫 {data.plies / 2}수 이내, 두는 쪽의 레이팅 기준입니다. 한 판에서는 처음 도달한 때만 세고 사전 밖의 수도 포함합니다. 국면 200판 미만은 빈도를, 수별 50판 미만은 승무패를 표시하지 않습니다.</p>
        <p>집계 {data.collected} UTC · <a href={data.source} target="_blank" rel="noreferrer">Lichess 공개 기보 · CC0</a></p>
      </details>
      : <small>집계가 없거나 200판 미만이라 사전 순서로 표시합니다.</small>)}
  </div>
}

export function MoveStats({ stats, total }) {
  const { games, wdl } = stats
  return <span className="numbers">
    <b>{percent(games, total)}</b> {fmt(games)}판
    {wdl && <span>백승 {percent(wdl[0], games)} · 무 {percent(wdl[1], games)} · 흑승 {percent(wdl[2], games)}</span>}
  </span>
}
