import { readFileSync } from 'node:fs'
import { validateVideos } from './build-study.js'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const input = process.argv[2] || 'content/videos.json'
const source = read(input)
const guides = read('content/guides.json').map(id => ({ id, ...read('content/' + id + '.json') }))
const lines = guides.flatMap(g =>
  g.sections.flatMap(s => s.lines.map(l => ({ family: g.id, id: l.id }))))
const channels = validateVideos(source, lines)
const count = rows => new Set(rows.map(v => v.videoId)).size
const reviewed = source.videos.filter(v => v.status === 'reviewed')
for (const guide of guides) {
  const routes = guide.sections.find(s => s.id === 'routes').lines
  const ids = new Set(lines.filter(l => l.family === guide.id).map(l => l.id))
  const items = source.videos.filter(v => v.family === guide.id || ids.has(v.line))
  const ready = items.filter(v => v.status === 'reviewed')
  const missing = routes.filter(l => !ready.some(v => v.line === l.id))
  console.log(guide.title, '· 검토한 영상', count(ready) + '편 · 전용 강의가 있는 변형',
    (routes.length - missing.length) + '/' + routes.length)
  if (missing.length) console.log('  전용 강의 미등록', missing.map(l => l.id + ' ' + l.label).join(', '))
  for (const v of items) {
    console.log(' ', [v.status, channels.get(v.channel).name, v.line || '공통', v.title].join(' · '))
  }
}
console.log('등록 채널 %d곳 · 영상 %d편 중 검토 완료 %d편 · 검토한 연결 %d건',
  channels.size, count(source.videos), count(reviewed), reviewed.length)
