import { test } from 'node:test'
import assert from 'node:assert/strict'
import { driveCache } from '../src/reader/driveCache.js'
import { Drive } from '../src/reader/drive.js'
import { hashPdf, onlinePdf } from '../src/reader/onlinePdf.js'

const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt'])

function fixture(limit) {
  const store = new Map()
  let index = { entries: [] }
  const read = async () => structuredClone(index)
  const update = async change => {
    const next = structuredClone(index)
    change(next, { put: (value, name) => store.set(name, value), delete: name => store.delete(name) })
    index = next
  }
  return { store, disk: driveCache(key, read, name => store.get(name), update, limit) }
}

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
