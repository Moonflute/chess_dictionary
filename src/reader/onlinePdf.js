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

// Keep the same content ID as an imported PDF. A Drive file ID alone isn't
// enough: replacing the contents must never attach the old notes to new text.
export async function onlinePdf(drive, id, parent, expected, signal, { disk, memory = new Map(), inspect = false } = {}) {
  const meta = await drive.pdfInfo(id, parent, signal)
  const checksum = /^[a-f0-9]{64}$/.test(meta.sha256Checksum) ? meta.sha256Checksum : null
  const size = Number(meta.size)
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
    return { online: true, hash, size: blob.size, chunkSize,
      readChunk: index => blob.slice(index * chunkSize, (index + 1) * chunkSize).arrayBuffer() }
  }
  if (!checksum || !Number.isSafeInteger(size) || size <= 0) {
    return whole(await drive.download(id, signal), signal)
  }

  const cache = await disk?.forBook(checksum, size, chunkSize).catch(() => null)
  signal?.throwIfAborted()
  let etag, complete
  async function block(index, cancel) {
    if (complete) return complete.readChunk(index)
    const start = index * chunkSize
    const end = Math.min(start + chunkSize, size) - 1
    const response = await drive.download(id, cancel, size <= chunkSize ? undefined : 'bytes=' + start + '-' + end)
    if (response.status === 200) {
      complete = await whole(response, cancel)
      return complete.readChunk(index)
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
  async function load(index, cancel) {
    const name = prefix + index
    let bytes = memory.get(name) || await cache?.read(index)
    cancel?.throwIfAborted()
    if (!bytes) {
      bytes = await block(index, cancel)
      cancel?.throwIfAborted()
      void cache?.write(index, bytes)
    }
    memory.delete(name)
    memory.set(name, bytes)
    if (memory.size > 8) memory.delete(memory.keys().next().value)
    return bytes
  }
  // Probe once before PDF.js asks for both ends concurrently. If Drive
  // ignores Range, a single verified Blob supplies all later requests.
  await load(0, signal)
  return {
    online: true, size, hash: checksum, chunkSize, pageCache: cache?.pageCache,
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
