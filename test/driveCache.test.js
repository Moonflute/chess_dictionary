import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cacheLimit, driveCache } from '../src/reader/driveCache.js'
import { Drive } from '../src/reader/drive.js'
import { cachedPdf, hashPdf, onlinePdf } from '../src/reader/onlinePdf.js'
import { Shelf } from '../src/reader/shelf.js'

const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt'])

function fixture(limit, entries = []) {
  const store = new Map()
  let index = { entries, generation: entries.length ? 'existing' : null }
  const read = async () => structuredClone(index)
  const update = async change => {
    const next = structuredClone(index)
    change(next, { put: (value, name) => store.set(name, value), delete: name => store.delete(name) })
    index = next
  }
  return { store, read, disk: driveCache(key, read, name => store.get(name), update, limit) }
}

test('existing caches grow beyond 64 MiB and 512 entries, up to a shared 2 GiB per device', async () => {
  const block = 512 * 1024
  const encrypted = block + 28
  assert.equal(cacheLimit, 2 * 1024 ** 3)
  // Use real encrypted chunk sizes in the index without allocating 2 GiB.
  for (const count of [512, Math.floor(cacheLimit / encrypted)]) {
    const entries = Array.from({ length: count }, (_, i) => ({ name: 'drive-pdf:older:' + i, bytes: encrypted }))
    const { read, disk } = fixture(undefined, entries)
    const book = await disk.forBook('new', block, block)
    await book.write(0, new ArrayBuffer(block))
    const retained = count === 512 ? count + 1 : count
    assert.deepEqual(await disk.status(), { enabled:true, bytes:retained * encrypted })
    const index = await read()
    assert.equal(index.entries[0].name, count === 512 ? 'drive-pdf:older:0' : 'drive-pdf:older:1')
    assert.equal(index.generation, 'existing')
    assert.equal((await book.read(0)).byteLength, block)
  }
})

test('limited browser space preserves headroom and accounts for already cached bytes', async t => {
  const { disk } = fixture()
  const quota = 1024 ** 3
  const reserve = 128 * 1024 ** 2
  let usage = quota - reserve - 32
  t.mock.getter(globalThis, 'navigator', () => ({ storage:{ estimate: async () => ({ quota, usage }) } }))
  await disk.reset(true)
  const open = () => disk.forBook('book', 12, 4)
  const book = await open()
  const bytes = new ArrayBuffer(4)
  await book.write(0, bytes)
  await book.write(1, bytes)
  assert.equal(await book.read(0), null)
  assert.deepEqual(await book.read(1), bytes)
  usage += 32
  await (await open()).write(2, bytes)
  assert.deepEqual(await (await open()).read(2), bytes)
  usage = quota
  await (await open()).write(1, bytes)
  assert.deepEqual(await disk.status(), { enabled:true, bytes:0 })
})

test('unavailable estimates and an unexpected quota error do not interrupt reading', async t => {
  const { disk, store } = fixture()
  t.mock.getter(globalThis, 'navigator', () => ({ storage:{ estimate: async () => { throw Error('unavailable') } } }))
  await disk.reset(true)
  const book = await disk.forBook('book', 8, 4)
  await book.write(0, new ArrayBuffer(4))
  assert.equal(store.size, 1)
  t.mock.method(store, 'set', () => { throw new DOMException('full', 'QuotaExceededError') })
  await book.write(1, new ArrayBuffer(4))
  assert.equal(store.size, 0)
  assert.deepEqual(await disk.status(), { enabled:true, bytes:0 })
})

test('the device cache is opt-in, authenticated, bounded, and clearing rejects late writes', async () => {
  const { store, disk } = fixture(256)
  const open = () => disk.forBook('alpha', 12, 4)
  assert.equal(await open(), null)
  await disk.reset(true)
  const book = await open()
  const bytes = Uint8Array.of(1, 2, 3, 4).buffer
  const page = { page: 6, src:'saved page', ratio:1.3 }
  await book.write(0, bytes)
  await book.write(1, bytes)
  await book.pageCache.save('alpha', page)
  assert.equal(store.size, 3)
  for (const data of store.values()) {
    assert.deepEqual(Object.keys(data).sort(), ['data','iv'])
    assert.equal(data.iv.byteLength, 12)
  }
  const reopened = await open()
  assert.deepEqual(await reopened.read(0), bytes)
  assert.deepEqual(await reopened.pageCache.load('alpha', 6), page)
  assert.equal(await reopened.pageCache.load('alpha', 8), null)
  const [a,b] = store.keys()
  store.set(a, store.get(b))
  assert.equal(await reopened.read(0), null)
  assert.equal(await (await disk.forBook('beta', 12, 4)).read(1), null)
  await disk.reset(true)
  await book.write(0, bytes)
  await book.pageCache.save('alpha', page)
  assert.deepEqual(await disk.status(), { enabled:true, bytes:0 })
  assert.equal(store.size, 0)
  await disk.reset(false)
  assert.equal(await open(), null)
})

test('recent books survive eviction, only requested entries are removed', async () => {
  const { disk } = fixture(64)
  const book = name => disk.forBook(name, 4, 4)
  await disk.reset(true)
  const a = await book('a'), b = await book('b'), c = await book('c')
  const bytes = new ArrayBuffer(4)
  await a.write(0, bytes)
  await b.write(0, bytes)
  await book('a')
  await c.write(0, bytes)
  assert.equal((await disk.status()).bytes, 64)
  assert.deepEqual(await a.read(0), bytes)
  assert.equal(await b.read(0), null)
  await disk.forget(['a'])
  assert.equal(await a.read(0), null)
  assert.deepEqual(await c.read(0), bytes)
})

test('an online source always checks the private file and matching hash before filling missing ranges', async () => {
  const { disk, store } = fixture()
  await disk.reset(true)
  const blob = new Blob(['%PDF-1.5\n%%EOF'])
  const hash = await hashPdf(blob)
  const drive = new Drive('test', 600)
  const meta = { shared:false, ownedByMe:true, parents:['p'], mimeType:'application/pdf',
    size:String(blob.size), sha256Checksum:hash }
  const saved = await disk.forBook(hash, blob.size, 512 * 1024)
  await saved.write(0, await blob.arrayBuffer())
  const open = () => onlinePdf(drive, 'id', 'p', hash, new AbortController().signal, { disk })
  let media = 0, checks = 0
  drive.info = async () => { checks++; return meta }
  drive.download = async () => { media++; return new Response(blob) }
  assert.deepEqual(await (await open()).readChunk(0), await blob.arrayBuffer())
  meta.shared = true
  await assert.rejects(open(), /공유/)
  meta.shared = false
  meta.sha256Checksum = 'a'.repeat(64)
  await assert.rejects(open(), /변경/)
  assert.equal(media, 0)
  assert.equal(checks, 3)
  meta.sha256Checksum = hash
  new Uint8Array([...store.values()][0].data)[0] ^= 1
  assert.deepEqual(await (await open()).readChunk(0), await blob.arrayBuffer())
  assert.equal(media, 1)
  delete meta.sha256Checksum
  assert.deepEqual(await (await open()).readChunk(0), await blob.arrayBuffer())
  assert.equal(media, 2)
})

const chunk = 512 * 1024
const signal = new AbortController().signal
async function source(disk, size = chunk * 11 + 37) {
  const data = new Uint8Array(size)
  for (let i = 0; i < size; i += chunk) data.fill(i / chunk, i, i + chunk)
  const hash = await hashPdf(new Blob([data]))
  const ranges = []
  const drive = {
    pdfInfo: async () => ({ size, sha256Checksum:hash }),
    async download(id, cancel, range) {
      ranges.push(range)
      if (!range) return new Response(data)
      const [start, end] = range.slice(6).split('-').map(Number)
      return new Response(data.slice(start, end + 1), { status:206,
        headers:{ 'Content-Range':'bytes ' + start + '-' + end + '/' + size } })
    },
  }
  const open = () => onlinePdf(drive, 'file', 'parent', hash, signal, { disk })
  return { data, hash, ranges, open, drive }
}

test('old ranges open immediately and fill only missing bytes before a full offline reopen', async () => {
  const { disk } = fixture()
  await disk.reset(true)
  const { data, hash, ranges, open } = await source(disk)
  const legacy = await disk.forBook(hash, data.length, chunk)
  for (const i of [0, 11]) await legacy.write(i, data.slice(i * chunk, (i + 1) * chunk))
  const layout = (await disk.books()).get(hash)
  assert.equal(layout.complete, false)
  let connections = 0
  const file = await cachedPdf(disk, hash, layout, async () => { connections++; return open() })
  assert.deepEqual(new Uint8Array(await file.readChunk(11, signal)), data.slice(11 * chunk))
  assert.equal(connections, 0)
  await file.fill(signal)
  assert.equal(connections, 1)
  assert.deepEqual(ranges, ['bytes=' + chunk + '-' + (9 * chunk - 1), 'bytes=' + 9 * chunk + '-' + (11 * chunk - 1)])
  const saved = (await disk.books()).get(hash)
  assert.equal(saved.complete, true)
  const local = await cachedPdf(disk, hash, saved, () => assert.fail('no Drive required'))
  for (let i = 0; i < saved.count; i++) {
    assert.deepEqual(new Uint8Array(await local.readChunk(i, signal)), data.slice(i * chunk, (i + 1) * chunk))
  }
  await disk.reset(false)
  assert.equal(await cachedPdf(disk, hash, saved), null)
})

test('a shelf opens the local book even during stalled reauthorization without overwriting progress', async () => {
  const { disk } = fixture()
  await disk.reset(true)
  const { hash, open, data } = await source(disk, chunk * 2)
  const file = await open()
  await file.fill(signal)
  const book = { id:hash, fileId:'id', parent:'parent', count:5, fields:{ current:{ at:10, value:{ page:4, offset:0 } } } }
  const written = []
  const shelf = new Shelf({ until:Date.now() + 60000, user:{}, storage:{
    pdfCache:disk, books:[book], fileIds:[], saveBook:async entry => written.push(entry),
    getFile:() => assert.fail('no offline pin needed'),
  } })
  shelf.connection = new Promise(() => {})
  shelf.autoTried = true
  shelf.connectDrive = () => assert.fail('no interactive reconnect')
  await shelf.open(hash)
  assert.equal(shelf.state.needPdf, null)
  assert.equal(shelf.state.reader.file.fromCache, true)
  assert.equal(shelf.state.cacheBooks.get(hash).complete, true)
  assert.equal(shelf.find(hash).fields.current.at, 10)
  assert.equal(written.length, 0)
  assert.equal(shelf.offlineRows().length, 0)
  assert.deepEqual(new Uint8Array(await shelf.state.reader.file.readChunk(1,signal)), data.slice(chunk))
  shelf.go(hash, 5)
  assert.equal(written.at(-1).fields.current.value.page, 5)
  assert.deepEqual(shelf.dirty(), [hash])
})

test('disabled, cleared or undersized caches do not launch a full background transfer', async () => {
  const { disk } = fixture(chunk * 2)
  const { open, ranges } = await source(disk)
  assert.ok(!(await open()).fill)
  await disk.reset(true)
  const first = await open()
  await first.fill(signal)
  const second = await open()
  await disk.reset(true)
  await second.fill(signal)
  assert.equal(ranges.length, 2)
  assert.equal((await disk.books()).size, 0)
})

test('a missing Drive checksum is verified from the whole response once and reused offline', async () => {
  const { disk } = fixture()
  await disk.reset(true)
  const { hash, drive, open, ranges } = await source(disk, 2 * chunk + 1)
  drive.pdfInfo = async () => ({})
  const file = await open()
  await file.fill(signal)
  assert.deepEqual(ranges, [undefined])
  const layout = (await disk.books()).get(hash)
  assert.ok(layout.complete)
  const local = await cachedPdf(disk, hash, layout, () => assert.fail('no Drive required'))
  assert.equal((await local.readChunk(2, signal)).byteLength, 1)
})

test('a partial cache retries a missing block with a fresh connection and rejects a changed source', async () => {
  const { disk } = fixture()
  await disk.reset(true)
  const { data, hash, open, ranges } = await source(disk, chunk * 2)
  const cache = await disk.forBook(hash, data.length, chunk)
  await cache.write(0, data.slice(0,chunk))
  const layout = (await disk.books()).get(hash)
  const sources = [
    { hash, size:data.length, readChunk:async () => { throw Error('disconnected') } },
    { hash:'b'.repeat(64), size:data.length },
  ]
  const local = await cachedPdf(disk, hash, layout, async () => sources.shift() || open())
  await assert.rejects(local.readChunk(1,signal), /disconnected/)
  await assert.rejects(local.readChunk(1,signal), /변경/)
  assert.equal((await disk.books()).get(hash).complete,false)
  assert.deepEqual(new Uint8Array(await local.readChunk(0,signal)),data.slice(0,chunk))
  assert.deepEqual(new Uint8Array(await local.readChunk(1,signal)),data.slice(chunk))
  assert.equal(ranges.length,1)
})
