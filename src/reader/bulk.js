import { newLinks } from './folders.js'
import { titleOf, valueOf } from './study.js'
import { withLabels } from './organization.js'

export function fileSize(bytes) {
  if (!bytes) return 'PDF'
  if (bytes < 1048576) return Math.ceil(bytes / 1024) + ' KB'
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB'
  return (bytes / 1073741824).toFixed(2) + ' GB'
}

export function downloadSize(rows) {
  const total = rows.reduce((sum, row) => sum + row.bytes, 0)
  return total ? fileSize(total) + (rows.some(row => !row.bytes) ? ' 이상' : '') : ''
}

// Scope the shortcut to the shelf's current filter and search. Use file IDs
// so a title edit or a synchronized reading record cannot change the match.
export function pendingDownloads(rows, books) {
  const visible = new Set(books.map(book => book.fileId))
  return rows.filter(row => !row.cached && visible.has(row.fileId))
}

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
      parent: source?.parent || book.parent, bytes: source?.bytes || book.bytes || 0, hash, cached: cached.has(hash) })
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
    const item = { name: row.title, index: done + failures.length + 1, total: rows.length, bytes: row.bytes }
    const report = details => progress({ ...item, ...details })
    report({ phase: '다운로드 중' })
    try {
      await download(row, report)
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
