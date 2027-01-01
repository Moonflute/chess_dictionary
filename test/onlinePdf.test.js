import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Drive } from '../src/reader/drive.js'
import { hashPdf, onlinePdf } from '../src/reader/onlinePdf.js'
import { pdfSource } from '../src/reader/pdfSource.js'
import { readFolders, savePicked } from '../src/reader/folders.js'
import { Shelf } from '../src/reader/shelf.js'

const block = 512 * 1024
const bytes = new Uint8Array(block * 16 + 87)
for (let i = 0; i < bytes.length; i += block) bytes.fill(i / block, i, i + block)
bytes.set(new TextEncoder().encode('\nstartxref\n10\n%%EOF\n'), bytes.length - 22)
const hash = await hashPdf(new Blob([bytes]))
const signal = new AbortController().signal
const meta = {
  ownedByMe: true, shared: false, parents: ['books'], mimeType: 'application/pdf',
  size: String(bytes.length), sha256Checksum: hash,
}
function media(range) {
  const [start, end] = range.slice(6).split('-').map(Number)
  return new Response(bytes.slice(start, end + 1), {
    status: 206, headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length },
  })
}

test('online reading uses authenticated, uncached, bounded requests and reuses the PDF ends across inspections', async t => {
  const drive = new Drive('test-grant', 60)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.cache, 'no-store')
    assert.equal(options.headers.Authorization, 'Bearer test-grant')
    if (url.includes('fields=')) return Response.json(meta)
    assert.ok(url.endsWith('files/pdf?alt=media'))
    calls.push(options.headers.Range)
    return media(options.headers.Range)
  })
  const file = await onlinePdf(drive, 'pdf', 'books', hash, signal)
  assert.equal(file.hash, hash)
  assert.equal(file.online, true)
  const page = await pdfSource(file, signal)
  assert.equal(calls.length, 2)
  assert.equal(calls[0], 'bytes=0-' + (block - 1))
  assert.equal(calls[1], 'bytes=' + (block * 16) + '-' + (bytes.length - 1))
  structuredClone(page.start, { transfer: [page.start.buffer] })
  const reopened = await pdfSource(file, signal)
  assert.deepEqual(reopened.start, bytes.slice(0, block))
  assert.equal(calls.length, 2)
  assert.deepEqual(await reopened.read(4 * block, 5 * block), bytes.slice(4 * block, 5 * block))
  assert.equal(calls.length, 3)
  await assert.rejects(file.readChunk(3, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(file.readChunk(-1, signal), RangeError)
  assert.equal(calls.length, 3)
})

test('inspection overlaps partial downloads and shares decrypted ranges across opens while checking Drive again', async () => {
  const drive = new Drive('test', 60)
  let checks = 0, release
  const streaming = new Promise(resolve => { release = resolve })
  const calls = []
  drive.info = async () => { checks++; return meta }
  drive.download = async (id, cancel, range) => {
    calls.push(range)
    const response = media(range)
    if (range.startsWith('bytes=0-')) {
      const bytes = response.arrayBuffer()
      response.arrayBuffer = () => streaming.then(() => bytes)
    } else release()
    return response
  }
  const memory = new Map()
  const file = await onlinePdf(drive, 'pdf', 'books', hash, signal, { memory, inspect:true })
  await pdfSource(file, signal)
  assert.equal(calls.length, 2)
  const next = await onlinePdf(drive, 'pdf', 'books', hash, signal, { memory })
  await pdfSource(next, signal)
  assert.equal(checks, 2)
  assert.equal(calls.length, 2)
  const [a,b] = await Promise.all([next.readChunk(1,signal), next.readChunk(1,signal)])
  assert.equal(calls.length, 3)
  assert.notEqual(a,b)
  assert.deepEqual(a,b)
  for (let i = 2; i < 12; i++) await next.readChunk(i,signal)
  assert.equal(memory.size,8)
})

test('missing checksum or a server ignoring Range uses a single temporary, verified PDF', async () => {
  for (const sha256Checksum of [hash, undefined]) {
    const drive = new Drive('test', 60)
    drive.info = async () => ({ ...meta, sha256Checksum })
    let calls = 0
    drive.download = async (id, signal, range) => {
      calls++
      assert.equal(Boolean(range), Boolean(sha256Checksum))
      return new Response(bytes)
    }
    const file = await onlinePdf(drive, 'pdf', 'books', hash, signal, { inspect:true })
    assert.equal(file.hash, hash)
    assert.equal(file.online, true)
    assert.deepEqual(new Uint8Array(await file.readChunk(1)), bytes.slice(block, 2 * block))
    assert.equal(calls, 1)
    drive.download = async () => new Response(new Uint8Array(bytes.length))
    await assert.rejects(onlinePdf(drive, 'pdf', 'books', hash, signal), /변경/)
  }
})

test('private PDF identity, ownership and parent are checked before reading. Bad ranges never reach PDF.js', async () => {
  const drive = new Drive('test', 60)
  drive.download = () => assert.fail('no media for a rejected file')
  for (const patch of [{ shared: true }, { ownedByMe: false }, { parents: ['elsewhere'] }, { trashed: true },
    { mimeType: 'text/plain' }, { capabilities: { canDownload: false } }, { sha256Checksum: 'a'.repeat(64) }]) {
    drive.info = async () => ({ ...meta, ...patch })
    await assert.rejects(onlinePdf(drive, 'pdf', 'books', hash, signal))
  }
  drive.info = async () => meta
  drive.download = async () => new Response(bytes.slice(0, block), { status: 206, headers: { 'Content-Range': 'bytes 1-4/5' } })
  await assert.rejects(onlinePdf(drive, 'pdf', 'books', hash, signal), /변경/)
  drive.download = async () => new Response(bytes.slice(0, 4), { status: 206 })
  await assert.rejects(onlinePdf(drive, 'pdf', 'books', hash, signal), /읽지/)
})

test('a suspended reader can resume missing ranges only from the same private PDF after Drive reconnects', async () => {
  const original = new Drive('old', 1)
  original.info = async () => meta
  original.download = async (id, cancel, range) => media(range)
  const replacement = new Drive('replacement', 3600)
  let metadata = { ...meta, shared:true }, downloads = 0
  replacement.info = async () => metadata
  replacement.download = async (id, cancel, range) => { downloads++; return media(range) }
  const file = await onlinePdf(original, 'pdf', 'books', hash, signal, {
    reconnect: async parent => { assert.equal(parent, 'books'); return replacement },
  })
  original.close()
  delete original.download
  await assert.rejects(file.readChunk(2, signal), /공유/)
  metadata = { ...meta, sha256Checksum:'b'.repeat(64) }
  await assert.rejects(file.readChunk(2, signal), /변경/)
  assert.equal(downloads, 0)
  metadata = meta
  assert.deepEqual(new Uint8Array(await file.readChunk(2, signal)), bytes.slice(block * 2, block * 3))
  assert.equal(downloads, 1)
})

test('closing an online book aborts outstanding page reads', async () => {
  const drive = new Drive('test', 60)
  drive.info = async () => meta
  const task = new AbortController()
  drive.download = async (id, cancel, range) => {
    if (range.startsWith('bytes=0-')) return media(range)
    assert.equal(cancel, task.signal)
    return new Promise((resolve, reject) => cancel.addEventListener('abort', () => reject(cancel.reason)))
  }
  const file = await onlinePdf(drive, 'pdf', 'books', hash, signal)
  const reading = pdfSource(file, task.signal)
  task.abort()
  await assert.rejects(reading, { name: 'AbortError' })
})

function fixture() {
  const fields = { current: { at: 1, value: { page: 4, offset: 0.2 } }, 'memo:4': { at: 1, value: 'plan' } }
  const book = { id: hash, name: 'Study', fileId: 'pdf', count: 10, fields, dirty: true }
  const other = { ...book, id: 'b'.repeat(64), fileId: 'second', fields: { hidden: { at: 1, value: true } } }
  const local = { ...book, id: 'local', fileId: undefined }
  const files = new Map([hash, other.id, local.id].map(id => [id, new Blob(['cached'])]))
  const drive = new Drive('test', 60)
  drive.info = async () => meta
  drive.download = async (id, signal, range) => media(range)
  const writes = []
  const storage = {
    device: 'test', books: [book, other, local], fileIds: [...files.keys()],
    saveBook: async (record, file) => writes.push({ record, file }),
    getFile: async id => files.get(id),
    removeCopies: async ids => ids.forEach(id => files.delete(id)),
  }
  const shelf = new Shelf({ storage, drive, user: {} })
  shelf.schedule = () => {}
  return { shelf, files, other, book, writes }
}

test('batch removal retains hidden books, progress, pending changes and local-only PDFs. Reopening never re-pins', async () => {
  const { shelf, files, book, other, writes } = fixture()
  assert.deepEqual(shelf.offlineRows().map(row => row.id), [hash, other.id])
  const books = shelf.state.books
  assert.equal(await shelf.removeCopies([hash, hash, 'local', other.id, 'fork']), 2)
  assert.deepEqual([...files.keys()], ['local'])
  assert.equal(shelf.state.books, books)
  assert.equal(shelf.find(hash), book)
  assert.equal(shelf.find(other.id), other)
  assert.ok(shelf.find(hash).dirty)
  assert.deepEqual(writes, [])
  assert.equal(shelf.cached.has(hash), false)
  await shelf.open(hash)
  assert.equal(shelf.state.error, '')
  assert.equal(shelf.state.reader.file.online, true)
  assert.equal(shelf.state.reader.id, hash)
  assert.equal(shelf.find(hash).fields.current.value.page, 4)
  assert.equal(shelf.find(hash).fields['memo:4'].value, 'plan')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].file, undefined)
  assert.equal(shelf.cached.has(hash), false)
  assert.equal(shelf.downloadRows()[0].cached, false)
  shelf.set({ reader: null })
  await shelf.open(hash)
  assert.equal(shelf.state.reader.file.online, true)
  assert.equal(shelf.offlineRows().length, 0)
})

test('failure preserves the offline state, and a saved book opens even with no Drive session', async () => {
  const { shelf, files } = fixture()
  shelf.storage.removeCopies = async () => { throw Error('quota') }
  await assert.rejects(shelf.removeCopies([hash]), /quota/)
  assert.equal(shelf.cached.has(hash), true)
  shelf.drive = null
  await shelf.open(hash)
  assert.equal(shelf.state.reader.file, files.get(hash))
  assert.equal(await shelf.removeCopies([hash]), 0)
  shelf.set({ reader: null })
  files.delete(hash)
  await shelf.open(hash)
  assert.equal(shelf.state.needPdf.id, hash)
  assert.equal(shelf.state.reader, null)
})

test('Picker lists synchronize references only and need no folder grant, media download or duplicate entry', async () => {
  const drive = new Drive('test', 60)
  const file = { fileId: 'picked', name: 'Study', hash, bytes: bytes.length }
  let index
  drive.savePrivate = async (tag, data) => {
    assert.equal(tag, 'pdf-picks-v1')
    index = data
    return { id: 'index', version: '1' }
  }
  drive.files = async ({ q, spaces }) => {
    assert.equal(spaces, 'appDataFolder')
    assert.match(q, /pdf-folders-v1.* or .*pdf-picks-v1/)
    return [{ id: 'index', version: '1', appProperties: { chessPrivate: 'pdf-picks-v1' } }]
  }
  drive.download = async id => {
    assert.equal(id, 'index')
    return new Response(index)
  }
  drive.connectFolder = () => assert.fail('no consent needed to list Picker files')
  const saved = await savePicked(drive, [file, { ...file, fileId: 'copy' }], [])
  assert.deepEqual(JSON.parse(await index.text()), [file])
  const folders = await readFolders(drive, [])
  assert.deepEqual(folders, [saved])
  const shelf = new Shelf({ drive, storage: { books: [], folders }, user: {} })
  await shelf.checkFolders(true)
  assert.equal(shelf.downloadRows()[0].parent, undefined)
  assert.equal(shelf.library()[0].fileId, file.fileId)
  assert.equal(await savePicked(drive, [file], shelf.library()), null)
})
