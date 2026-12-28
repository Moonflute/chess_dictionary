import { readRecord } from '../reader/sync.js'
import { mergeFields } from '../reader/study.js'

export function backup(books) {
  return { version: 1, books: books.filter(b => !b.linked && Object.keys(b.fields).length)
    .map(({ id, name, count, fields }) => ({ id, name, count, fields })) }
}

// Only transfer validated study fields for a PDF already in the library.
// Never take a Drive file ID, PDF bytes, access settings or cover from a backup.
export async function restore(shelf, data) {
  if (data?.version !== 1 || !Array.isArray(data.books)) throw Error('체스 학습 기록 백업 파일을 선택하세요.')
  const incoming = data.books.map(row => readRecord({ ...row, schema: 1, fileId: 'local' }, row.id))
  let matched = 0
  for (const row of incoming) {
    const book = shelf.find(row.id)
    if (!book || book.count !== row.count) continue
    const fields = mergeFields(book.fields, row.fields)
    await shelf.persist({ ...book, fields, dirty: true })
    shelf.schedule()
    matched++
  }
  return { matched, skipped: data.books.length - matched }
}
