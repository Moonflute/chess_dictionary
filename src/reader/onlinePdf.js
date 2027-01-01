import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

const chunkSize = 512 * 1024
const changed = 'Drive의 PDF가 변경되었습니다. 원본과 폴더 목록을 확인하세요.'
const incomplete = 'Drive에서 PDF를 모두 읽지 못했어요. 연결을 확인하고 다시 시도하세요.'

export async function hashPdf(file, signal) {
  const hash = sha256.create()
  for (let start = 0; start < file.size; start += chunkSize) {
    signal?.throwIfAborted()
    hash.update(new Uint8Array(await file.slice(start, start + chunkSize).arrayBuffer()))
  }
  return bytesToHex(hash.digest())
}

// Only an unlocked library can supply this cache. A source that was opened
// offline can also fetch a missing block once the session reconnects.
export async function cachedPdf(disk, hash, layout, connect) {
  if (!layout || layout.chunkSize !== chunkSize) return null
  const { size, count } = layout
  const cache = await disk.forBook(hash, size, chunkSize)
  if (!cache || (!cache.has(0) && !cache.has(count - 1))) return null
  let source
  async function remote(signal, read) {
    if (!source) source = connect(signal).then(file => {
      if (file.hash !== hash || file.size !== size) throw Error(changed)
      return file
    })
    const pending = source
    try { return await read(await pending) }
    catch (error) {
      if (source === pending) source = null
      throw error
    }
  }
  return {
    online: true, fromCache: true, hash, size, chunkSize, pageCache: cache.pageCache,
    async readChunk(index, signal) {
      signal?.throwIfAborted()
      if (!Number.isSafeInteger(index) || index < 0 || index >= count) throw RangeError('Invalid PDF chunk')
      const bytes = await cache.read(index)
      signal?.throwIfAborted()
      if (bytes) return bytes
      return remote(signal, file => file.readChunk(index, signal))
    },
    fill: !layout.complete && (async signal => {
      if (await cache.canFill()) await remote(signal, file => file.fill?.(signal))
    }),
  }
}

// Keep the same content ID as an imported PDF. A Drive file ID alone isn't
// enough: replacing the contents must never attach the old notes to new text.
export async function onlinePdf(drive, id, parent, expected, signal, { disk, memory = new Map(), inspect = false, reconnect } = {}) {
  const meta = await drive.pdfInfo(id, parent, signal)
  let checksum = /^[a-f0-9]{64}$/.test(meta.sha256Checksum) ? meta.sha256Checksum : null
  let size = Number(meta.size)
  if (expected && checksum && checksum !== expected) throw Error(changed)
  signal?.throwIfAborted()

  // Drive can omit a checksum or ignore Range. Verify the temporary Blob
  // before giving any bytes to PDF.js. Never reuse it based on file ID.
  async function whole(response, cancel) {
    if (response.status !== 200) throw Error(incomplete)
    const blob = await response.blob()
    if (!blob.size || (size && blob.size !== size)) throw Error(incomplete)
    const hash = await hashPdf(blob, cancel)
    if ((checksum || expected) && hash !== (checksum || expected)) throw Error(changed)
    checksum = hash
    size = blob.size
    return blob
  }
  let etag, complete
  if (!checksum || !Number.isSafeInteger(size) || size <= 0) {
    complete = await whole(await drive.download(id, signal), signal)
  }

  const cache = await disk?.forBook(checksum, size, chunkSize).catch(() => null)
  signal?.throwIfAborted()
  async function block(index, cancel, stop = index + 1) {
    const current = drive
    try { return await readBlock(current, index, cancel, stop) }
    catch (error) {
      // The browser may have slept through the whole renewal window. A
      // resumed PDF may switch sessions only for the very same private file.
      if (!reconnect || current.token || cancel?.aborted) throw error
      const next = await reconnect(parent)
      cancel?.throwIfAborted()
      if (!next?.token || next === current) throw error
      if (drive !== next) {
        const latest = await next.pdfInfo(id, parent, cancel)
        if (latest.sha256Checksum !== checksum || Number(latest.size) !== size) throw Error(changed)
        drive = next
      }
      return readBlock(next, index, cancel, stop)
    }
  }
  async function readBlock(connection, index, cancel, stop) {
    const start = index * chunkSize
    const end = Math.min(stop * chunkSize, size) - 1
    if (complete) return complete.slice(start, end + 1).arrayBuffer()
    const response = await connection.download(id, cancel, size <= chunkSize ? undefined : 'bytes=' + start + '-' + end)
    if (response.status === 200) {
      complete = await whole(response, cancel)
      return complete.slice(start, end + 1).arrayBuffer()
    }
    // Content-Range and ETag aren't always exposed in a cross-origin response.
    etag ||= response.headers.get('ETag')
    const range = response.headers.get('Content-Range')
    if (response.status !== 206 || (range && range !== 'bytes ' + start + '-' + end + '/' + size) ||
        (etag && response.headers.get('ETag') && response.headers.get('ETag') !== etag)) {
      await response.body?.cancel()
      throw Error(changed)
    }
    // Inspection always needs the PDF trailer. Once the headers confirm
    // partial delivery, fetch it while the first block is still streaming.
    const [bytes] = await Promise.all([
      response.arrayBuffer(),
      inspect && index === 0 && size > chunkSize && load(Math.ceil(size / chunkSize) - 1, cancel),
    ])
    cancel?.throwIfAborted()
    if (bytes.byteLength !== end - start + 1) throw Error(incomplete)
    return bytes
  }
  const pending = new Map()
  const prefix = checksum + ':' + size + ':'
  let batch
  async function load(index, cancel) {
    const name = prefix + index
    let bytes = memory.get(name) || await cache?.read(index)
    cancel?.throwIfAborted()
    if (!bytes) {
      const active = batch
      if (active && index >= active.start && index < active.stop) {
        const offset = (index - active.start) * chunkSize
        bytes = (await active.data).slice(offset, offset + chunkSize)
      } else bytes = await block(index, cancel)
      cancel?.throwIfAborted()
      void cache?.write(index, bytes)
    }
    memory.delete(name)
    memory.set(name, bytes)
    if (memory.size > 8) memory.delete(memory.keys().next().value)
    return bytes
  }

  // After the first page, fill holes only, in at most 4 MiB per request.
  // Rendering can share an in-flight batch or read a different page directly.
  async function fill(cancel) {
    await cache.flush()
    const count = Math.ceil(size / chunkSize)
    for (let i = 0; i < count;) {
      cancel.throwIfAborted()
      if (cache.has(i)) { i++; continue }
      if (!await cache.canFill()) return
      const cached = memory.get(prefix + i) || await pending.get(i)
      if (cached) {
        if (!await cache.write(i++, cached)) return
        continue
      }
      let stop = i + 1
      while (stop < count && stop < i + 8 && !cache.has(stop) && !pending.has(stop) &&
        !memory.has(prefix + stop)) stop++
      const start = i
      batch = { start, stop, data: block(start, cancel, stop) }
      try {
        const bytes = await batch.data
        for (; i < stop; i++) {
          cancel.throwIfAborted()
          const offset = (i - start) * chunkSize
          if (!cache.has(i) && !await cache.write(i, bytes.slice(offset, offset + chunkSize))) return
        }
      } finally { batch = null }
    }
  }
  // Probe once before PDF.js asks for both ends concurrently. If Drive
  // ignores Range, a single verified Blob supplies all later requests.
  await load(0, signal)
  return {
    online: true, size, hash: checksum, chunkSize, pageCache: cache?.pageCache, fill: cache && fill,
    async readChunk(index, cancel) {
      cancel?.throwIfAborted()
      if (!Number.isSafeInteger(index) || index < 0 || index * chunkSize >= size) throw RangeError('Invalid PDF chunk')
      if (!pending.has(index)) pending.set(index, load(index, cancel).finally(() => pending.delete(index)))
      const bytes = await pending.get(index)
      cancel?.throwIfAborted()
      // PDF.js transfers ownership of its input buffers to the worker.
      return bytes.slice(0)
    },
  }
}
