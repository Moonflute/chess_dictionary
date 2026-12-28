import { mergeFields, titleOf, valueOf } from './study.js'

// A user choice (including "no series") always wins over a filename hint.
export function suggestedSeries(original) {
  const text = original.normalize('NFKC').trim()
  const tagged = text.match(/^[\s*#|【[■_-]*시리즈[\s*#|】\]_:·-]*[[【]?([^\]】|:·_-]+)/i)
  const name = tagged?.[1].trim()
  const prefix = name || text.replace(/^\[(오프닝|전략|전술|이론)\]\s*/i, '')
  const family = prefix.match(/^\[?(starting[\s_]+out|winning[\s_]+chess)(?:[\s\]_:.-]|$)/i)
  if (!family) return name || ''
  return /^starting/i.test(family[1]) ? 'Starting Out' : 'Winning Chess'
}

export function seriesTitle(book) {
  const name = seriesOf(book).name
  if (!name || valueOf(book, 'title') || seriesKey(name) !== seriesKey(suggestedSeries(book.name))) return titleOf(book)
  // Suppress repeated labels only in the expanded series. Preserve the
  // original for searching, editing, and all other views.
  const text = book.name.normalize('NFKC').trim()
  const at = text.toLowerCase().indexOf(name.toLowerCase())
  if (at < 0) return text
  const strip = value => value.replace(/^[\s\]】|_:·-]+/, '')
  let short = strip(text.slice(at + name.length))
  if (short.toLowerCase().startsWith(name.toLowerCase())) short = strip(short.slice(name.length))
  return short || text
}

export function seriesOf(book) {
  return valueOf(book, 'series') ?? { name: book.sample ? '' : suggestedSeries(book.name), volume: 0 }
}

export const seriesKey = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
export const validSeries = value => typeof value?.name === 'string' && value.name.length <= 120 &&
  Number.isSafeInteger(value.volume) && value.volume >= 0 && value.volume <= 9999

export function groupBooks(books) {
  const groups = new Map()
  for (const book of books) {
    const name = seriesOf(book).name
    const key = seriesKey(name)
    if (!groups.has(key)) groups.set(key, { key, name, books: [] })
    groups.get(key).books.push(book)
  }
  for (const group of groups.values()) {
    if (!group.key) continue
    group.books.sort((a, b) => (seriesOf(a).volume || Infinity) - (seriesOf(b).volume || Infinity) ||
      titleOf(a).localeCompare(titleOf(b), 'ko', { numeric: true }))
  }
  return [...groups.values()].sort((a, b) => Number(!a.key) - Number(!b.key))
}

// Before a PDF has been opened it has no local book record. Store just its
// display fields, keyed by content hash or Drive ID, never by a title.
export const labelKey = book => book.hash ? 'pdf:' + book.hash : 'drive:' + book.fileId

export function withLabels(book, labels) {
  if (!labels || book.sample) return book
  const byId = labels['drive:' + book.fileId]
  const byHash = labels['pdf:' + (book.hash || book.id)]
  if (!byId && !byHash) return book
  const fields = mergeFields(book.fields, mergeFields(byId || {}, byHash || {}))
  if (fields.title === book.fields.title && fields.series === book.fields.series) return book
  return { ...book, fields }
}

export function mergeLabels(labels, incoming) {
  const merged = { ...labels }
  for (const [id, updates] of Object.entries(incoming || {})) {
    if (!/^(pdf:[a-f0-9]{64}|drive:[\w-]{1,100})$/.test(id)) continue
    const fields = {}
    for (const [key, field] of Object.entries(updates || {})) {
      if (!Number.isSafeInteger(field?.at)) continue
      if ((key === 'title' && typeof field.value === 'string') ||
          (key === 'series' && validSeries(field.value))) fields[key] = field
    }
    merged[id] = mergeFields(merged[id] || {}, fields)
  }
  return merged
}
