import { checkSetup, mergeFields, patchFields, titleOf } from '../reader/study.js'
import { validSamples } from '../reader/diagramMemory.js'
import { missingSamples, prepareEdit } from './corrections.js'
import { validOpeningLog } from '../learning/openings.js'

// Extracted positions and personal edits have different lifetimes. A retry
// replaces the immutable PDF snapshot but never the notes, attempts or deletes.
const bookTag = 'workbook-v1'
const logTag = 'problem-log-v1'
const openingTag = 'opening-log-v1'
const hash = /^[a-f0-9]{64}$/
const positive = n => Number.isSafeInteger(n) && n > 0
const string = (v, limit) => typeof v === 'string' && v.length <= limit
export const levels = ['미분류', '초급', '중급', '고급']
export const problemKey = (book, row) => book + ':' + row.page + ':' + row.slot
export const displayId = key => 'P' + key.slice(0, 10).toUpperCase() + '-' + key.split(':').slice(1).join('-')
export const selfCheck = row => !!row.clip && row.review === '스캔 결과 확인'
export const emptyIndex = () => ({ fields: {}, dirty: [] })

function validLine(row) {
  return string(row?.fen, 120) && Array.isArray(row.moves) && row.moves.length <= 80 &&
    row.moves.every(s => string(s, 16)) && string(row.topic, 100) && levels.includes(row.level)
}

function validSet(entry) {
  const set = entry?.value
  if (!positive(entry?.at) || !string(set?.title, 1000) || !Array.isArray(set.rows)) return false
  if (set.retry !== undefined) {
    const retry = set.retry
    if (!positive(retry?.requested) || ![retry.matched,retry.recovered,retry.selfCheck].every(n => Number.isSafeInteger(n) && n>=0) ||
        retry.matched > retry.requested || retry.recovered+retry.selfCheck > retry.matched) return false
  }
  const seen = new Set()
  for (const row of set.rows) {
    if (!validLine(row) || !positive(row.page) || !positive(row.slot) || !positive(row.number) ||
        (row.answerPage != null && !positive(row.answerPage)) || !string(row.excerpt, 1200) ||
        (row.clip !== undefined && (!string(row.clip,20000) || !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(row.clip))) ||
        !string(row.review, 120)) return false
    if (row.box !== undefined) {
      const { x,y,size,height=size } = row.box || {}
      if (![x,y,size,height].every(Number.isFinite) || x<0 || y<0 || size<=0 || height<=0) return false
    }
    const key = row.page + ':' + row.slot
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

function validLog(fields) {
  if (!fields || typeof fields !== 'object') return false
  return Object.entries(fields).every(([key, field]) => {
    if (!/^[a-f0-9]{64}:[1-9]\d*:[1-9]\d*:(star|note|edit|deleted|try:[\w-]+)$/.test(key) ||
        !positive(field?.at)) return false
    const type = key.split(':')[3], value = field.value
    if (type === 'edit') {
      if (!validLine(value) || (value.sourceFen !== undefined && !string(value.sourceFen,120)) ||
          (value.samples !== undefined && !validSamples(value.samples))) return false
      if (!value.positionOnly) return !!value.moves.length
      try { return value.positionOnly === true && !value.moves.length && checkSetup(value.fen) === value.fen }
      catch { return false }
    }
    if (type === 'note') return string(value, 4000)
    if (type === 'try') return ['right', 'wrong', 'revealed'].includes(value)
    return typeof value === 'boolean'
  })
}

function editedRow(row,edit) {
  if (!edit) return row
  const { fen,topic,level } = edit
  const pending = missingSamples(row,edit).length
  const correction = pending ? '보정 대기' : edit.samples?.length ? '보정 '+edit.samples.length+'칸' : ''
  const common = { ...row, fen,topic,level, correction, samples:edit.samples, sourceFen:edit.sourceFen || row.fen,
    manualPlacement:!!edit.positionOnly || !!edit.samples?.length || !!pending }
  if (!edit.positionOnly) return { ...common, moves:edit.moves, review:'' }
  // A position alone is never a solution. A retry can verify an answer
  // against the fixed position, without replacing that position.
  if (row.fen===fen && !row.review && row.moves.length) return common
  return { ...common, moves:[], review:row.clip ? '스캔 결과 확인' : '정답 수순 확인' }
}

export function problems(sets, log, books) {
  const titles = new Map(books.map(b => [b.id, titleOf(b)]))
  const history = new Map()
  for (const [key, field] of Object.entries(log)) {
    const i = key.indexOf(':try:')
    if (i === -1) continue
    const id = key.slice(0, i)
    if (!history.has(id)) history.set(id, [])
    history.get(id).push(field)
  }
  const rows = []
  for (const [bookId, { value }] of Object.entries(sets)) {
    for (const row of value.rows) {
      const key = problemKey(bookId, row)
      const get = name => log[key + ':' + name]?.value
      if (get('deleted')) continue
      const edit = get('edit')
      const attempts = (history.get(key) || []).sort((a,b) => a.at - b.at)
      rows.push({ ...editedRow(row,edit), key, bookId, title: titles.get(bookId) || value.title, id: displayId(key), originalIssue:row.review,
        note: get('note') || '', star: !!get('star'), attempts, status: attempts.at(-1)?.value || 'new' })
    }
  }
  return rows
}

function save(shelf, part, index) {
  shelf.set({ [part]: index })
  return shelf.storage.saveBank(part, index).catch(error => {
    shelf.set({ storageError: '학습 기록을 저장하지 못했어요. 기기 저장 공간을 확인하세요.' })
    throw error
  })
}

export async function register(shelf, book, rows, targets) {
  const id = book.id
  if (!rows.length && !targets) throw Error('인식할 수 있는 문제를 찾지 못했어요. 문제 페이지를 확인하세요.')
  const current = shelf.state.workbooks
  const prev = current.fields[id]?.value.rows || []
  const byKey = new Map(prev.map(r => [problemKey(id,r), r]))
  const requested = targets && new Set(targets.map(r => r.key))
  const personal = shelf.state.problemLog.fields
  const retry = requested && { requested:requested.size, recovered:0, selfCheck:0, matched:0 }
  for (const row of rows) {
    const key = problemKey(id,row), old = byKey.get(key)
    const edit = personal[key+':edit']?.value
    if (personal[key+':deleted']?.value || (edit && (!edit.positionOnly || row.fen!==edit.fen))) continue
    const prior = old && editedRow(old,edit)
    if (requested && (!requested.has(key) || !prior?.review || old.number !== row.number)) continue
    if (retry) retry.matched++
    // Never lose a playable solution or an answer image on a weaker scan.
    if (prior && row.review && (!prior.review || (selfCheck(prior) && !selfCheck(row)))) continue
    if (retry && !row.review) retry.recovered++
    if (retry && selfCheck(row) && !selfCheck(prior)) retry.selfCheck++
    byKey.set(key, row)
  }
  if (!byKey.size) throw Error('등록된 문제를 찾지 못했어요.')
  const sorted = [...byKey.values()].sort((a,b) => a.page - b.page || a.slot - b.slot)
  const { fields } = patchFields(current, { [id]: { title: titleOf(book), rows: sorted, ...(retry && { retry }) } })
  if (!hash.test(id) || !validSet(fields[id])) throw Error('문제 데이터 형식을 확인해 주세요.')
  await save(shelf, 'workbooks', { fields, dirty: [...new Set([...current.dirty, id])] })
  shelf.schedule()
  const log = shelf.state.problemLog.fields
  const active = sorted.filter(r => !log[problemKey(id,r)+':deleted']?.value)
  const pending = active.map(r => editedRow(r,log[problemKey(id,r)+':edit']?.value)).filter(r => r.review)
  const manual = pending.filter(selfCheck).length
  return { added: sorted.length - prev.length, total: active.length, automatic: active.length - pending.length,
    manual, review: pending.length - manual, ...(retry && { retry }) }
}

export function recordOpening(shelf,key,value) {
  const { fields } = patchFields(shelf.state.openingLog, { [key]:value })
  save(shelf, 'openingLog', { fields,dirty:['opening'] }).catch(() => {})
  shelf.schedule()
}

function updateLog(shelf,changes) {
  const { fields } = patchFields(shelf.state.problemLog, changes)
  save(shelf, 'problemLog', { fields, dirty: ['log'] }).catch(() => {})
  shelf.schedule()
}

export function changeProblem(shelf, key, change) {
  updateLog(shelf,Object.fromEntries(Object.entries(change).map(([k,v]) => [key + ':' + k, v])))
}

export function rememberCorrections(shelf, results) {
  const log = shelf.state.problemLog.fields
  const changes = {}
  for (const { key, edit, learned } of results) {
    // PDF reads may finish after a newer edit, a deletion, or logout.
    if (!shelf.session?.closed && !log[key+':deleted']?.value && log[key+':edit']?.value === edit) {
      changes[key+':edit'] = learned
    }
  }
  if (Object.keys(changes).length) updateLog(shelf,changes)
  return shelf.state.problemLog.fields
}

export function pendingCorrections(bookId,rows,log) {
  const pending = []
  for (const row of rows) {
    const key = problemKey(bookId,row)
    const edit = log[key+':edit']?.value
    if (edit && !log[key+':deleted']?.value && missingSamples(row,edit).length) pending.push({key,row,edit})
  }
  return pending
}

function queueCorrections(shelf,bookId,requests,signal) {
  // Keep only one extra PDF worker alive at a time, even during rapid edits.
  const capture = async () => {
    if (shelf.session?.closed || signal?.aborted) return
    if (!shelf.cached.has(bookId) && !shelf.state.cacheBooks.has(bookId) &&
        (!shelf.drive?.token || !navigator.onLine)) return
    const log = shelf.state.problemLog.fields
    const active = requests.filter(r=>log[r.key+':edit']?.value===r.edit && !log[r.key+':deleted']?.value)
    if (!active.length) return
    const { captureCorrections } = await import('./convert.js')
    const results = await captureCorrections(shelf,bookId,active,signal)
    if (!signal?.aborted) rememberCorrections(shelf,results)
  }
  shelf.learning = (shelf.learning || Promise.resolve()).then(capture).catch(() => {
    // A later conversion has the same PDF open and can recover the examples.
  })
}

export function saveProblemEdit(shelf,row,value) {
  // Save first. A missing PDF must never block an edit or open a login dialog.
  const edit = prepareEdit(row,value)
  changeProblem(shelf,row.key,{ edit })
  if (missingSamples(row,edit).length) queueCorrections(shelf,row.bookId,[{key:row.key,row,edit}])
}

export function resumeCorrections(shelf,bookId) {
  if (!shelf.state.workbooks.fields[bookId]) return
  const controller = new AbortController()
  const timer = setTimeout(() => {
    const { workbooks,problemLog } = shelf.state
    const requests = pendingCorrections(bookId,workbooks.fields[bookId]?.value.rows || [],problemLog.fields)
    if (requests.length) queueCorrections(shelf,bookId,requests,controller.signal)
  },1500)
  return () => { clearTimeout(timer); controller.abort() }
}
// Only a conversion uploads a large book. Exercise attempts use an independent
// small per-device file. All remote files live in Drive's hidden appDataFolder.
export async function syncBank(shelf, drive) {
  const own = new Map(), device = shelf.device
  for (const file of await drive.privateFiles(bookTag, logTag, openingTag)) {
    const { chessPrivate: tag, book, device: writer } = file.appProperties
    const isBook = tag === bookTag && hash.test(book)
    const opening = tag === openingTag
    if (!isBook && !opening && tag !== logTag) continue
    if (writer === device) own.set(isBook ? book : opening ? 'opening' : 'log', file.id)
    if (drive.versions.get(file.id) === file.version) continue
    const data = await (await drive.download(file.id)).json()
    if (data?.schema !== 1 || !(isBook ? validSet(data.entry) : opening ? validOpeningLog(data.fields) : validLog(data.fields))) {
      throw Error('Drive 학습 기록 파일의 형식을 확인하세요.')
    }
    const part = isBook ? 'workbooks' : opening ? 'openingLog' : 'problemLog'
    const index = shelf.state[part] || emptyIndex()
    const fields = mergeFields(index.fields, isBook ? { [book]: data.entry } : data.fields)
    await save(shelf, part, { ...index, fields })
    drive.versions.set(file.id, file.version)
  }
  for (const [part,tag] of [['workbooks',bookTag], ['problemLog',logTag], ['openingLog',openingTag]]) {
    for (const id of shelf.state[part]?.dirty || []) {
      const { fields } = shelf.state[part]
      const isBook = part === 'workbooks'
      const body = isBook ? { entry: fields[id] } : { fields }
      const bytes = new Blob([JSON.stringify({ schema: 1, ...body })], { type: 'application/octet-stream' })
      const result = own.has(id) ? await drive.replace(own.get(id), bytes)
        : await drive.savePrivate(tag, bytes, { device, ...(isBook && { book: id }) })
      drive.versions.set(result.id, result.version)
      const latest = shelf.state[part]
      if (isBook ? fields[id] === latest.fields[id] : fields === latest.fields) {
        await save(shelf, part, { ...latest, dirty: latest.dirty.filter(k => k !== id) })
      }
    }
  }
}
