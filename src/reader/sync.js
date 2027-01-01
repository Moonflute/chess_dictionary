import { samples } from './samples.js'
import { mergeFields, replayBoard, validDiagramFen } from './study.js'
import { colors, validInk } from '../learning/records.js'
import { validDiagram } from './diagramMemory.js'
import { validView } from './layout.js'
import { validSeries } from './organization.js'

const isSample = id => samples.some(s => s.id === id)
const isId = id => typeof id === 'string' && /^[\w-]+$/.test(id)

function validLine(line) {
  if (typeof line?.fen !== 'string' || !Array.isArray(line.moves) || !Number.isSafeInteger(line.cursor) ||
    line.cursor < 0 || line.cursor > line.moves.length || line.moves.some(move => typeof move !== 'string')) return false
  if (line.diagram !== undefined) return line.diagram===true && !line.moves.length && validDiagramFen(line.fen)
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
    const [type, number, id, attempt] = key.split(':')
    if (key === 'current') {
      if (!Number.isSafeInteger(value?.page) || value.page > count || value.page < 1 ||
        !Number.isFinite(value.offset) || value.offset < -1 || value.offset > 1) continue
    } else if (key === 'bookmeta') {
      if (!['planned','reading','done'].includes(value?.status) || typeof value.tags !== 'string') continue
    } else if (key === 'boardEnabled') {
      if (typeof value !== 'boolean') continue
    } else if (key === 'view:wide' || key === 'view:vertical') {
      if (!validView(value)) continue
    } else if (type === 'activity') {
      if (!/^\d{4}-\d\d-\d\d$/.test(number) || !isId(id) || !Number.isSafeInteger(value?.seconds) ||
        value.seconds < 0 || !Array.isArray(value.pages) || !value.pages.every(p => Number.isInteger(p) && p >= 1 && p <= count)) continue
    } else if (key === 'title' && typeof value === 'string') {
      // Title is independent of the PDF file name.
    } else if (key === 'series' && validSeries(value)) {
      // Optional series name and volume number.
    } else if (key === 'hidden' && typeof value === 'boolean') {
      // Hiding a book leaves the original PDF untouched.
    } else if (/^[1-9]\d*$/.test(number) && Number(number) <= count) {
      if (type === 'memo' && typeof value !== 'string') continue
      if (type === 'mark' && typeof value !== 'boolean') continue
      if (type === 'board' && (!value || !validLine(value) || (value.base && !validLine(value.base)))) continue
      if (type === 'board' && value.branches != null &&
        (!Array.isArray(value.branches) || !value.branches.every(validLine))) continue
      if (type === 'board' && value.shapes != null && (!Array.isArray(value.shapes) ||
        !value.shapes.every(s => typeof s?.fen === 'string' && colors.includes(s.color) &&
          typeof s.move === 'string' && /^[a-h][1-8][a-h][1-8]$/.test(s.move)))) continue
      if (type === 'ink' && (!isId(id) || !validInk(value))) continue
      if (type === 'diagram' && (!isId(id) || attempt !== undefined || !validDiagram(value))) continue
      if (type === 'quiz' && (!isId(id) || (value !== null && (!validLine(value) ||
        !value.moves.length || typeof value.prompt !== 'string')))) continue
      if (type === 'answer' && (!isId(id) || !isId(attempt) || typeof value !== 'boolean')) continue
      if (type === 'note' && value !== null && (typeof value?.text !== 'string' || !value.line || !validLine(value.line))) continue
      if (!['board', 'memo', 'mark', 'note', 'ink', 'quiz', 'answer', 'diagram'].includes(type)) continue
    } else continue
    valid[key] = field
  }
  return { id, name, count, fileId, fields: valid,
    ...(isId(record.parent) && { parent: record.parent }),
    cover: typeof cover === 'string' && cover.startsWith('data:image/jpeg;base64,') ? cover : undefined }
}

// One small snapshot per book and writing device. A delayed upload cannot
// replace the other device's whole book. Merge only changed versions on polls.
export async function synchronize(drive, device, store) {
  const files = await drive.list()
  const dirs = await drive.folders(files)
  const pdfs = new Map(), own = new Map()
  let ownLabels
  for (const file of files) {
    const props = file.appProperties
    if (props.kind === 'labels') {
      if (props.device === device) ownLabels = file
      if (drive.versions.get(file.id) === file.version) continue
      const data = await (await drive.download(file.id)).json()
      if (data?.schema === 1) await store.receiveLabels(data.labels)
      drive.versions.set(file.id, file.version)
      continue
    }
    if (props.kind === 'pdf') pdfs.set(props.book, file)
    if (props.kind !== 'record') continue
    if (props.device === device) own.set(props.book, file)
    if (drive.versions.get(file.id) === file.version) continue
    const data = await (await drive.download(file.id)).json()
    const incoming = readRecord(data, props.book)
    const local = store.find(incoming.id)
    const book = local
      ? { ...local, fileId: local.fileId || incoming.fileId, fields: mergeFields(local.fields, incoming.fields),
          ...(!local.parent && incoming.parent && (!local.fileId || local.fileId === incoming.fileId) && { parent: incoming.parent }) }
      : incoming
    await store.persist(book)
    drive.versions.set(file.id, file.version)
  }
  if (store.state?.labelsDirty) {
    const labels = store.state.labels
    const data = new Blob([JSON.stringify({ schema: 1, labels })], { type: 'application/json' })
    const result = ownLabels ? await drive.replace(ownLabels.id, data) : await drive.create({
      name: '도서 정리 · ' + device.slice(0, 6) + '.json', mimeType: data.type, parents: [dirs.study],
      appProperties: { chessStudy: 'v1', kind: 'labels', device },
    }, data)
    drive.versions.set(result.id, result.version)
    if (store.state.labels === labels) await store.saveLabels(labels, false)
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
