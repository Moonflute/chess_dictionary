import { titleOf } from '../reader/study.js'

export const colors = ['#ffce38', '#ee647c', '#56cdae', '#4489ee', '#1b3038']
export const tools = ['highlight', 'pen', 'underline']
export const dayKey = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(x => String(x).padStart(2, '0')).join('-')
const intervals = [1, 3, 7, 14]

export function schedule(history) {
  let streak = 0, due = 0
  for (const { at, correct } of history) {
    streak = correct ? streak + 1 : 0
    const next = new Date(at)
    if (correct) {
      next.setHours(0, 0, 0, 0)
      next.setDate(next.getDate() + intervals[Math.min(streak - 1, intervals.length - 1)])
    }
    due = next.getTime()
  }
  return { due, streak }
}

export function cardsFor(books) {
  const cards = []
  for (const book of books) {
    const answers = new Map()
    for (const [key, { at, value }] of Object.entries(book.fields)) {
      if (!key.startsWith('answer:')) continue
      const id = key.split(':')[2]
      if (!answers.has(id)) answers.set(id, [])
      answers.get(id).push({ at, correct: value })
    }
    for (const [key, { at, value }] of Object.entries(book.fields)) {
      if (!key.startsWith('quiz:') || !value) continue
      const [, number, id] = key.split(':')
      const history = (answers.get(id) || []).sort((a, b) => a.at - b.at)
      cards.push({ ...value, key, id, bookId: book.id, title: titleOf(book), page: Number(number),
        created: at, history, ...schedule(history) })
    }
  }
  return cards.sort((a,b) => a.due - b.due || b.created - a.created)
}

export function monthStats(books, month) {
  const days = {}
  const pages = new Set()
  const get = day => days[day] ??= { seconds: 0, pages: new Set(), solved: 0, correct: 0 }
  for (const book of books) {
    for (const [key, { value, at }] of Object.entries(book.fields)) {
      const [type, date] = key.split(':')
      if (type === 'activity' && date.startsWith(month + '-')) {
        const item = get(date)
        item.seconds += value.seconds
        for (const page of value.pages) {
          pages.add(book.id + '/' + page)
          item.pages.add(book.id + '/' + page)
        }
      }
      if (type === 'answer') {
        const day = dayKey(new Date(at))
        if (day.startsWith(month + '-')) {
          get(day).solved++
          if (value) get(day).correct++
        }
      }
    }
  }
  const sum = k => Object.values(days).reduce((n, item) => n + item[k], 0)
  return { days, pages: pages.size, seconds: sum('seconds'), correct: sum('correct'), solved: sum('solved') }
}

// One counter per device/day. Flush changes on page exit and periodically,
// never count time spent in a hidden tab or more than 90s of inactivity.
export function trackReading(shelf, id, page) {
  let last = Date.now(), active = last, pending = 0
  function flush() {
    const now = Date.now()
    if (last) pending += Math.max(0, Math.min(now, active + 90000) - last)
    last = document.hidden ? 0 : now
    const key = 'activity:' + dayKey(new Date(now)) + ':' + shelf.device
    const entry = shelf.find(id).fields[key]?.value || { seconds: 0, pages: [] }
    const seconds = Math.floor(pending / 1000)
    if (seconds || !entry.pages.includes(page)) {
      pending -= seconds * 1000
      shelf.change(id, { [key]: { seconds: entry.seconds + seconds, pages: [...new Set([...entry.pages, page])] } })
    }
  }
  const wake = () => {
    if (Date.now() - active > 90000) flush()
    active = Date.now()
  }
  const events = new AbortController()
  const options = { signal: events.signal, passive: true }
  for (const event of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(event, wake, options)
  document.addEventListener('visibilitychange', () => { flush(); if (!document.hidden) wake() }, options)
  window.addEventListener('pagehide', flush, options)
  flush()
  const timer = setInterval(flush, 20000)
  return () => { clearInterval(timer); events.abort(); flush() }
}

export function validInk(stroke) {
  return stroke === null || (tools.includes(stroke?.tool) && colors.includes(stroke.color) &&
    Array.isArray(stroke.points) && stroke.points.length > 0 && stroke.points.length <= 4096 &&
    stroke.points.every(p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && n >= 0 && n <= 10000)))
}
