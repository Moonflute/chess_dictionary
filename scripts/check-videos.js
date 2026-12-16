import { readFileSync } from 'node:fs'
import { validateVideos } from './build-study.js'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const input = process.argv[2] || 'content/videos.json'
const source = read(input)
const lines = read('content/guides.json').flatMap(family =>
  read('content/' + family + '.json').sections.flatMap(s => s.lines.map(l => ({ family, id: l.id }))))
const channels = validateVideos(source, lines)
const families = new Set()
for (const v of source.videos) {
  const family = v.family || lines.find(l => l.id === v.line).family
  families.add(family)
  console.log([v.status, channels.get(v.channel).name, family, v.line || '개요', v.title].join(' · '))
}
console.log('채널 %d개, 오프닝 %d개, 강의 %d편, 검토 완료 %d편',
  channels.size, families.size, source.videos.length, source.videos.filter(v => v.status === 'reviewed').length)
