import { problemKey, displayId } from '../bank/store.js'
import { titleOf } from '../reader/study.js'

// Resolve only attempted questions. Large workbooks can contain thousands
// of images, none of which need to be copied into a statistics record.
export function bankActivity(books,workbooks,log) {
  const attempts = new Map()
  for (const [key,{at,value}] of Object.entries(log)) {
    const i = key.indexOf(':try:')
    if (i === -1) continue
    const id = key.slice(0,i)
    if (log[id+':deleted']?.value) continue
    if (!attempts.has(id)) attempts.set(id,[])
    attempts.get(id).push({ key,at,value })
  }
  const events = []
  if (!attempts.size) return events
  const titles = new Map(books.map(b => [b.id,titleOf(b)]))
  for (const [bookId,{value}] of Object.entries(workbooks)) {
    for (const row of value.rows) {
      const id = problemKey(bookId,row)
      if (!attempts.has(id)) continue
      for (const event of attempts.get(id)) events.push({
        ...event, bookId,id, code:displayId(id), type:'bank', number:row.number,
        title:titles.get(bookId) || value.title,
      })
    }
  }
  return events
}
