import { samples } from './samples.js'
import { mergeFields, replayBoard } from './study.js'

const isSample = id => samples.some(s => s.id === id)
const isId = id => typeof id === 'string' && /^[\w-]+$/.test(id)

function validLine(line) {
  if (typeof line.fen !== 'string' || !Array.isArray(line.moves) || !Number.isSafeInteger(line.cursor) ||
    line.cursor < 0 || line.cursor > line.moves.length || line.moves.some(move => typeof move !== 'string')) return false
  try { replayBoard({ ...line, cursor: line.moves.length }); return true }
  catch { return false }
}

// Drive files can be hand-edited. Never pass unchecked PGN/FEN or page numbers to the reader.
export function readRecord(record, id) {
  const { schema, name, count, fileId, fields, cover } = record
  if (schema !== 1 || record.id !== id || typeof name !== 'string' || !fields ||
    !Number.isSafeInteger(count) || count < 1 || (!isSample(id) && (!/^[0-9a-f]{64}$/.test(id) || !isId(fileId)))) {
    throw Error('학습 기록 파일의 형식을 확인하세요.')
  }
  const valid = {}
  for (const [key, field] of Object.entries(fields)) {
    if (!Number.isSafeInteger(field?.at)) continue
    const { value } = field
    const [type, number] = key.split(':')
    if (key === 'current') {
      if (!Number.isSafeInteger(value?.page) || value.page > count || value.page < 1 ||
        !Number.isFinite(value.offset) || value.offset < -1 || value.offset > 1) continue
    } else if (key === 'title' && typeof value === 'string') {
      // Title is independent of the PDF file name.
    } else if (key === 'hidden' && typeof value === 'boolean') {
      // Hiding a book leaves the original PDF untouched.
    } else if (/^[1-9]\d*$/.test(number) && Number(number) <= count) {
      if (type === 'memo' && typeof value !== 'string') continue
      if (type === 'mark' && typeof value !== 'boolean') continue
      if (type === 'board' && (!value || !validLine(value) || (value.base && !validLine(value.base)))) continue
      if (type === 'note' && value !== null && (typeof value?.text !== 'string' || !value.line || !validLine(value.line))) continue
      if (!['board', 'memo', 'mark', 'note'].includes(type)) continue
    } else continue
    valid[key] = field
  }
  return { id, name, count, fileId, fields: valid,
    cover: typeof cover === 'string' && cover.startsWith('data:image/jpeg;base64,') ? cover : undefined }
}

// One small snapshot per book and writing device. A delayed upload cannot
// replace the other device's whole book. Merge only changed versions on polls.
export async function synchronize(drive, device, store) {
  const files = await drive.list()
  const dirs = await drive.folders(files)
  const pdfs = new Map(), own = new Map()
  for (const file of files) {
    const props = file.appProperties
    if (props.kind === 'pdf') pdfs.set(props.book, file)
    if (props.kind !== 'record') continue
    if (props.device === device) own.set(props.book, file)
    if (drive.versions.get(file.id) === file.version) continue
    const data = await (await drive.download(file.id)).json()
    const incoming = readRecord(data, props.book)
    const local = store.find(incoming.id)
    const book = local
      ? { ...local, fileId: local.fileId || incoming.fileId, fields: mergeFields(local.fields, incoming.fields) }
      : incoming
    await store.persist(book)
    drive.versions.set(file.id, file.version)
  }
  for (const id of store.dirty()) {
    let book = store.find(id)
    if (!book.sample && !book.fileId) {
      const fileId = pdfs.get(id)?.id || await drive.addPdf(book, await store.file(id), dirs.books)
      book = { ...store.find(id), fileId }
      await store.persist(book)
    }
    await drive.write(book, device, own.get(id), dirs.study)
    // An edit made while the request was in flight needs a second upload.
    if (book.fields === store.find(id).fields) await store.persist({ ...book, dirty: false })
  }
  return dirs.root
}
