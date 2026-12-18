import Icon from './Icon'
import { videosFor } from './library'

export default function Lectures({ videos, family, title, line }) {
  const links = videosFor(videos, family, line?.id)
  if (!links.length) return null

  return <details className="lectures">
    <summary>유튜브 강의 {new Set(links.map(v => v.videoId)).size}편</summary>
    {links.map(v => <a key={v.url} href={v.url} target="_blank" rel="noreferrer">
      <small>{v.line ? line.label : title + ' 공통'} · {v.channel}
        {v.language && (v.language === 'ko' ? ' · 한국어' : ' · 영어')}
        {v.kind === 'game' && ' · 실전'}
        {v.start > 0 && ' · ' + Math.floor(v.start / 60) + ':' + String(v.start % 60).padStart(2, '0') + '부터'}
      </small>
      <strong lang={v.language}>{v.title} <Icon name="external" size={14} /></strong>
      <span>{v.point}</span>
    </a>)}
  </details>
}
