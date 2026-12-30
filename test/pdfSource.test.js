import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileSource, sealFile } from '../src/access/sealed.js'
import { pdfSource } from '../src/reader/pdfSource.js'
import { pageCache } from '../src/reader/pageCache.js'

const MiB = 1024 * 1024
const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
const signal = new AbortController().signal

test('an existing encrypted PDF opens from its first and last blocks, then reads only the requested bytes', async () => {
  const bytes = new Uint8Array(8 * MiB + 35)
  for (let i = 0; i < bytes.length; i += MiB) bytes.fill(i / MiB, i, i + MiB)
  const stored = await sealFile(key, 'book', new Blob([bytes]))
  const source = fileSource(key, 'book', stored)
  const reads = []
  const pdf = await pdfSource({ ...source, readChunk(i) { reads.push(i); return source.readChunk(i) } }, signal)
  assert.deepEqual(reads, [0, 8])
  assert.equal(pdf.size, bytes.length)
  assert.equal(pdf.rangeChunkSize, MiB)
  assert.deepEqual(pdf.start, bytes.slice(0, MiB))
  // PDF.js transfers the supplied ArrayBuffer to its worker.
  structuredClone(pdf.start, { transfer: [pdf.start.buffer] })
  assert.deepEqual(await pdf.read(8 * MiB, pdf.size), bytes.slice(8 * MiB))
  assert.deepEqual(reads, [0, 8])
  const start = 3 * MiB - 4, end = 4 * MiB + 5
  assert.deepEqual(await pdf.read(start, end), bytes.slice(start, end))
  assert.deepEqual(reads, [0, 8, 2, 3, 4])
  assert.deepEqual(await pdf.read(0, 32), bytes.slice(0, 32))
  await assert.rejects(pdf.read(0, pdf.size + 1), RangeError)
})

test('individual blocks still authenticate the book, block order and total count when read lazily', async () => {
  const stored = await sealFile(key, 'book', new Blob([new Uint8Array(4 * MiB)]))
  await assert.rejects(pdfSource(fileSource(key, 'wrong', stored), signal))
  const missing = { chunks: stored.chunks.slice(0, 3) }
  await assert.rejects(pdfSource(fileSource(key, 'book', missing), signal))
  const [first, second, third, last] = stored.chunks
  const swapped = fileSource(key, 'book', { chunks: [first, third, second, last] })
  const pdf = await pdfSource(swapped, signal)
  await assert.rejects(pdf.read(MiB, 2 * MiB))
  assert.throws(() => fileSource(key, 'book', { chunks: [] }))
})

test('small and unusually long PDF trailers preserve the exact original bytes, with a capped full read', async () => {
  const small = new Blob(['%PDF-1.4\n%%EOF'])
  const stored = await sealFile(key, 'book', small)
  const pdf = await pdfSource(fileSource(key, 'book', stored), signal)
  assert.deepEqual(pdf.data, new Uint8Array(await small.arrayBuffer()))
  const trailer = '\nstartxref\n10\n%%EOF\n'
  const long = new Blob([new Uint8Array(5 * MiB), trailer])
  assert.deepEqual((await pdfSource(long, signal)).data, new Uint8Array(await long.arrayBuffer()))
  const reads = []
  const large = await pdfSource({
    size: 100 * MiB + trailer.length, chunkSize: MiB,
    readChunk(index) {
      reads.push(index)
      return index === 100 ? new TextEncoder().encode(trailer).buffer : new ArrayBuffer(MiB)
    },
  }, signal)
  assert.equal(large.data, undefined)
  assert.ok(reads.length < 12)
  assert.equal(large.start.length, large.rangeChunkSize)
})

test('parallel page requests have bounded reads and closing a book cancels pending work', async () => {
  const control = new AbortController()
  const reads = []
  let finish
  const waiting = new Promise(resolve => { finish = resolve })
  const pdf = await pdfSource({
    size: 10240, chunkSize: 1024,
    async readChunk(index) {
      if (index && index !== 9) {
        reads.push(index)
        await waiting
      }
      return new ArrayBuffer(1024)
    },
  }, control.signal)
  const tasks = Array.from({ length: 8 }, (_, i) => pdf.read((i + 1) * 1024, (i + 2) * 1024))
  assert.equal(reads.length, 4)
  control.abort()
  finish()
  const results = await Promise.allSettled(tasks)
  assert.ok(results.every(result => result.reason?.name === 'AbortError'))
  assert.equal(reads.length, 4)
})

test('a private resume image is encrypted, bound to one book and replaced when the page changes', async () => {
  const storage = new Map()
  const cache = pageCache(key, name => storage.get(name), (name, value) => storage.set(name, value))
  const image = { page: 12, ratio: 1.3, crop: { x: 0, y: 0, w: 1, h: 1 }, src: 'data:image/jpeg;base64,AAAA' }
  await cache.save('alpha', image)
  const saved = [...storage.values()][0]
  assert.deepEqual(Object.keys(saved).sort(), ['data', 'iv'])
  assert.deepEqual(await cache.load('alpha', 12), image)
  assert.equal(await cache.load('alpha', 13), null)
  await cache.save('alpha', { ...image, page: 13 })
  assert.equal(storage.size, 1)
  assert.equal(await cache.load('alpha', 12), null)
  const wrongBook = pageCache(key, () => saved)
  assert.equal(await wrongBook.load('beta', 12), null)
  await cache.save('alpha', { ...image, src: 'x'.repeat(MiB + 1) })
  assert.equal((await cache.load('alpha', 13)).page, 13)
})

test('an unavailable cache never blocks reading or saving progress', async () => {
  const full = () => { throw new DOMException('full', 'QuotaExceededError') }
  const cache = pageCache(key, full, full)
  assert.equal(await cache.load('book', 1), null)
  await cache.save('book', { page: 1, src: 'data:image/jpeg;base64,AAAA' })
})
