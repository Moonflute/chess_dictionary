import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cacheLimit, driveCache } from '../src/reader/driveCache.js'
import { Drive } from '../src/reader/drive.js'
import { hashPdf, onlinePdf } from '../src/reader/onlinePdf.js'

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

test('a cached Drive PDF still requires a fresh private-file check and a matching hash', async () => {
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
