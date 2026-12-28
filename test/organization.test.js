import { test } from 'node:test'
import assert from 'node:assert/strict'
import { downloadBatch, downloadRows, downloadSize, pendingDownloads } from '../src/reader/bulk.js'
import { Drive } from '../src/reader/drive.js'
import { groupBooks, mergeLabels, seriesOf, seriesTitle, suggestedSeries, withLabels } from '../src/reader/organization.js'
import { newLinks } from '../src/reader/folders.js'
import { Shelf } from '../src/reader/shelf.js'
import { patchFields, titleOf } from '../src/reader/study.js'
import { readRecord, synchronize } from '../src/reader/sync.js'

const hash = 'a'.repeat(64)
const second = 'b'.repeat(64)
const file = { name: '[시리즈][Winning Chess] Tactics', hash, bytes: 345, fileId: 'first', parent: 'folder' }
const other = { ...file, name: '[시리즈][Winning chess] Strategy', hash: second, fileId: 'other' }
const folder = { files: [file, { ...file, fileId: 'copy', name: 'copy' }, other] }
const book = { name: file.name, count: 68, fileId: file.fileId, id: hash, fields: {} }

test('recognize series in filename variants without grouping arbitrary topics or rating tags', () => {
  for (const name of ['[오프닝]Starting Out_1 d4', '[Starting out] French', '*시리즈-Starting Out-Open games']) {
    assert.equal(suggestedSeries(name), 'Starting Out')
  }
  for (const name of ['[전술][600] 실전 전술', '[이론] Winning strategy', 'Silman']) {
    assert.equal(suggestedSeries(name), '')
  }
  const [one, two] = newLinks([], [folder])
  assert.equal(seriesTitle(one), 'Tactics')
  assert.equal(seriesTitle({ ...one, name: '[시리즈][Winning Chess] Winning Chess Tactics' }), 'Tactics')
  const first = patchFields(one, { title: '내 전술책', series: { name: 'Winning Chess', volume: 2 } })
  const groups = groupBooks([first, patchFields(two, { series: { name: 'winning chess', volume: 1 } })])
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].books.map(b => b.fileId), ['other', 'first'])
  const removed = patchFields(first, { series: { name: '', volume: 0 } })
  assert.equal(seriesOf(removed).name, '')
  assert.equal(titleOf(removed), '내 전술책')
  assert.equal(seriesTitle(first), '내 전술책')
  assert.equal(removed.name, file.name)
})

test('batch listing joins folder sources, device cache and remote records by ID and content, never display title', () => {
  const local = patchFields(book, { title: other.name })
  const state = { books: [local], folders: [folder, folder] }
  const cached = new Set([hash])
  const rows = downloadRows(state, cached)
  assert.deepEqual(rows.map(row => [row.fileId, row.cached, row.parent]),
    [['first', true, 'folder'], ['other', false, 'folder']])
  assert.equal(rows[0].title, rows[1].title)
  assert.equal(rows[0].name, file.name)
  assert.equal(rows[0].hash, hash)
  assert.deepEqual(downloadRows(state, cached, folder), rows)
  assert.equal(newLinks([local, { ...book, id: second, fileId: 'other' }], [folder]).length, 0)
  assert.equal(downloadRows({ ...state, books: [patchFields(local, { hidden: true })] }, cached).length, 1)
})

test('the shelf shortcut selects only visible, uncached Drive originals, including books with synced notes', () => {
  const synced = patchFields(book, { title: '바꾼 제목', 'memo:3': '기록' })
  const third = { ...book, fileId: 'third', id: 'c'.repeat(64) }
  const state = { books: [synced, third], folders: [folder] }
  const rows = downloadRows(state, new Set([third.id]))
  const links = newLinks(state.books, state.folders)
  assert.deepEqual(pendingDownloads(rows, [...state.books, ...links]).map(row => row.fileId), ['first', 'other'])
  assert.deepEqual(pendingDownloads(rows, links).map(row => row.fileId), ['other'])
  assert.deepEqual(pendingDownloads(rows, [third]), [])
  assert.equal(pendingDownloads(rows, [synced])[0].title, '바꾼 제목')
  assert.equal(downloadSize([{ bytes: 52428800 }, { bytes: 0 }]), '50.0 MB 이상')
  assert.equal(downloadSize([{ bytes: 1073741824 }]), '1.00 GB')
  assert.equal(downloadSize([{ bytes: 0 }]), '')
})

test('per-book progress reports the received bytes without changing the downloaded PDF', async () => {
  const drive = new Drive('test', 60)
  const data = new Uint8Array([37, 80, 68, 70, 10, 21, 22, 23])
  drive.info = async () => ({ ownedByMe: true, shared: false, parents: ['folder'], mimeType: 'application/pdf' })
  drive.download = async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(data.slice(0, 4))
      controller.enqueue(data.slice(4))
      controller.close()
    },
  }), { headers: { 'Content-Length': String(data.length) } })
  const reports = []
  const file = await drive.downloadPdf('first', 'folder', undefined, (done, size) => reports.push([done, size]))
  assert.deepEqual(reports, [[4, 8], [8, 8]])
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), data)
  const aborted = AbortSignal.abort()
  await assert.rejects(drive.downloadPdf('first', 'folder', aborted, () => {}), { name: 'AbortError' })
})

test('batch processing is serial, continues past a bad PDF and stops on cancellation without reverting earlier files', async () => {
  const rows = ['a', 'b', 'c', 'd'].map(title => ({ title }))
  const control = new AbortController()
  let busy = false
  const seen = []
  const status = await downloadBatch(rows, async row => {
    assert.equal(busy, false)
    busy = true
    await Promise.resolve()
    busy = false
    if (row.title === 'b') throw Error('invalid')
    if (row.title === 'c') control.abort()
  }, control.signal, state => seen.push(state.name))
  assert.deepEqual(seen, ['a', 'b', 'c'])
  assert.equal(status.done, 2)
  assert.equal(status.stopped, true)
  assert.equal(status.remaining, 1)
  assert.deepEqual(status.failures, [{ row: rows[1], message: 'invalid' }])
  const failed = await downloadBatch(rows, async () => { throw Object.assign(Error('full'), { stopBatch: true }) },
    new AbortController().signal, () => {})
  assert.equal(failed.remaining, 3)
})

test('a title set before download follows the PDF even when Drive did not supply its hash', () => {
  const anonymous = { files: [{ ...file, hash: undefined }] }
  const storage = { books: [], folders: [anonymous], saveLabels: async () => {} }
  const shelf = new Shelf({ storage, user: {}, drive: null })
  const [link] = shelf.library()
  shelf.organize([[link, { title: '표시명', series: { name: '모음', volume: 12 } }]])
  assert.equal(shelf.pending(), true)
  const result = withLabels(book, shelf.state.labels)
  assert.equal(titleOf(result), '표시명')
  assert.equal(seriesOf(result).volume, 12)
  assert.equal(result.name, file.name)
  const later = patchFields(result, { title: '바꾼 제목' })
  assert.equal(titleOf(withLabels(later, shelf.state.labels)), '바꾼 제목')
  assert.equal(newLinks([later], [anonymous]).length, 0)
  const copy = { files: [{ ...file, fileId: 'copy', hash: undefined }] }
  assert.equal(newLinks([{ ...later, duplicateFileIds: ['copy'] }], [copy]).length, 0)
})

test('linked labels sync independently of PDFs and do not change original metadata or overwrite a newer edit', async () => {
  const drive = {
    list: async () => drive.files || [], folders: async () => ({ study: 'study' }), versions: new Map(),
    create: async (meta, blob) => {
      drive.files = [{ ...meta, id: 'labels', version: 1 }]
      drive.download = async () => new Response(blob)
      return drive.files[0]
    },
  }
  const make = () => new Shelf({ drive: null, storage: { books: [], folders: [folder], saveLabels: async () => {} }, user: {} })
  const a = make(), b = make()
  a.organize([[a.library()[0], { title: '나의 책', series: { name: '나의 묶음', volume: 1 } }]])
  await synchronize(drive, 'laptop', a)
  assert.equal(a.pending(), false)
  assert.equal(drive.files.length, 1)
  assert.equal(drive.files[0].appProperties.kind, 'labels')
  await synchronize({ ...drive, versions: new Map() }, 'mobile', b)
  assert.equal(titleOf(b.library()[0]), '나의 책')
  assert.equal(b.library()[0].name, file.name)
  assert.equal(seriesOf(b.library()[0]).name, '나의 묶음')
  assert.equal(b.pending(), false)
  const older = { ['pdf:' + hash]: { title: { value: 'older', at: 12 } } }
  assert.equal(titleOf(withLabels(book, mergeLabels(b.state.labels, older))), '나의 책')
})

test('hand-edited labels and invalid series fields are ignored and direct selections retain their folder', () => {
  const invalid = { title: { at: 9, value: {} }, 'memo:3': { at: 10, value: 'x' },
    series: { at: 9, value: { name: {}, volume: 3 } } }
  assert.deepEqual(withLabels(book, mergeLabels({}, { ['pdf:' + hash]: invalid })), book)
  const data = readRecord({ ...book, schema: 1, parent: 'verified-folder', fields: invalid }, hash)
  assert.equal(data.fields.series, undefined)
  assert.equal(data.parent, 'verified-folder')
  assert.equal(readRecord({ ...book, schema: 1, parent: 'bad/id' }, hash).parent, undefined)
})
