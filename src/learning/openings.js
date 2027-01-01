import { limitOf, readProgress, recordResult } from '../practice.js'
import { dayKey } from './records.js'

const identifier = /^[a-zA-Z0-9_-]{1,100}$/
const validId = id => typeof id === 'string' && identifier.test(id) && !Object.hasOwn(Object.prototype,id)
const indices = a => Array.isArray(a) && a.length <= 1000 && a.every(n => Number.isInteger(n) && n >= 0 && n < 1000) && new Set(a).size === a.length
const count = n => Number.isSafeInteger(n) && n > 0

// Version 1 of opening practice kept only the latest score and total rounds.
// Import once per device, without giving old rounds a made-up completion date.
export function legacyPractice(raw,guides) {
  try { return readProgress(raw,guides) } catch { return {} }
}

export function validOpeningLog(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false
  return Object.entries(fields).every(([key,entry]) => {
    if (!count(entry?.at)) return false
    const value = entry.value
    const [type,id,day,...rest] = key.split(':')
    if (rest.length || !validId(id)) return false
    if (type==='view') return /^\d{4}-\d\d-\d\d$/.test(day) && value === true
    if (day !== undefined) return false
    if (type==='saved') return typeof value === 'boolean'
    if (type==='round') {
      if (!validId(value?.id) || !indices(value.questions) || !value.questions.length || !indices(value.missed)) return false
      const asked = new Set(value.questions)
      return value.missed.every(n => asked.has(n))
    }
    if (type!=='legacy' || !value || typeof value !== 'object' || Array.isArray(value)) return false
    return Object.entries(value).every(([line,r]) => validId(line) && typeof r?.saved === 'boolean' &&
      (r.rounds === undefined ? r.saved : count(r.rounds) && count(r.total) && Number.isInteger(r.correct) &&
        r.correct >= 0 && r.correct <= r.total && indices(r.missed)))
  })
}

export function roundEntry(id,session) {
  return { id, questions:session.questions, missed:session.missed }
}

export function openingHistory(fields,guides = []) {
  const progress = {}, events = []
  const lines = new Map(guides.flatMap(g => g.lines.map(line => [line.id,{ line,family:g.shortTitle }])))
  const ordered = Object.entries(fields).sort(([a,x],[b,y]) => x.at-y.at || a.localeCompare(b))
  let legacy = 0
  for (const [key,{value}] of ordered) {
    if (!key.startsWith('legacy:')) continue
    for (const [id,record] of Object.entries(value)) {
      legacy += record.rounds || 0
      const prior = progress[id]
      const saved = !!(record.saved || prior?.saved)
      if (!record.rounds) progress[id] = { ...prior,saved }
      else {
        const limit = lines.has(id) ? limitOf(lines.get(id).line) : Infinity
        const missed = [...new Set([...(prior?.missed || []), ...record.missed])].filter(i => i<limit).sort((a,b) => a-b)
        progress[id] = { saved, rounds:(prior?.rounds || 0)+record.rounds, total:record.total,correct:record.correct,missed }
      }
    }
  }
  for (const [key,{at,value}] of ordered) {
    const [type,name,day] = key.split(':')
    if (type==='legacy') continue
    if (type==='saved') {
      progress[name] = { ...progress[name], saved:value }
      continue
    }
    const id = type==='round' ? value.id : name
    const info = lines.get(id)
    const event = { key,id,day:day || dayKey(new Date(at)),at, line:info?.line,
      title:info ? info.family+' · '+info.line.label : '오프닝 '+id }
    if (type==='round') {
      if (!info || value.questions.every(i => i<limitOf(info.line))) {
        progress[id] = recordResult(progress[id],{ ...value,done:true })
      }
      event.total = value.questions.length
      event.correct = event.total-value.missed.length
    }
    events.push(event)
  }
  return { progress, events, legacy }
}
