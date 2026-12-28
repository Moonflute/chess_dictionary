import { newLinks } from './folders.js'
import { titleOf, valueOf } from './study.js'
import { withLabels } from './organization.js'

// Folder scans and synchronized book records can refer to the same PDF.
// Keep the original filename and ID separate from the user's display name.
export function downloadRows({ books, folders, labels }, cached, preview) {
  const files = new Map(folders.flatMap(folder => folder.files.map(file => [file.fileId, file])))
  const sources = preview ? newLinks([], [preview]) : [...books, ...newLinks(books, folders)]
  const byId = new Map(books.map(book => [book.fileId, book]))
  for (const book of books) for (const id of book.duplicateFileIds || []) byId.set(id, book)
  const byHash = new Map(books.map(book => [book.id, book]))
  const rows = []
  const seen = new Set()
  for (const item of sources) {
    if (!item.fileId || item.sample) continue
    const book = withLabels(byId.get(item.fileId) || byHash.get(item.hash) || item, labels)
    if (valueOf(book, 'hidden')) continue
    const source = preview ? item : files.get(item.fileId)
    const hash = book.linked ? book.hash : book.id
    if (hash && seen.has(hash)) continue
    if (hash) seen.add(hash)
    rows.push({ name: item.name, title: titleOf(book), fileId: item.fileId,
      parent: source?.parent || book.parent, bytes: source?.bytes || 0, hash, cached: cached.has(hash) })
  }
  return rows
}

// One PDF at a time keeps memory use bounded on phones. An unfinished batch
// is recoverable by choosing the remaining, uncached rows on the next visit.
export async function downloadBatch(rows, download, signal, progress) {
  const failures = []
  let done = 0
  for (const row of rows) {
    if (signal.aborted) break
    progress({ name: row.title, index: done + failures.length + 1, total: rows.length })
    try {
      await download(row)
      done++
    } catch (error) {
      if (signal.aborted) break
      failures.push({ row, message: error.message })
      if (error.name === 'QuotaExceededError' || error.status === 401 || error.name === 'AbortError' ||
        error.stopBatch) break
    }
  }
  return { done, failures, remaining: rows.length - done - failures.length, stopped: signal.aborted }
}
