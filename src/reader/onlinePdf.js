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
export async function onlinePdf(drive, id, parent, expected, signal) {
  const meta = await drive.pdfInfo(id, parent, signal)
  const checksum = /^[a-f0-9]{64}$/.test(meta.sha256Checksum) ? meta.sha256Checksum : null
  const size = Number(meta.size)
  if (expected && checksum && checksum !== expected) throw Error(changed)
  signal?.throwIfAborted()

  // Drive can omit a checksum or ignore Range. Read one temporary Blob in
  // those cases, verify it, and never put it in IndexedDB or Cache Storage.
  async function whole(response, cancel) {
    if (response.status !== 200) throw Error(incomplete)
    const blob = await response.blob()
    if (!blob.size || (size && blob.size !== size)) throw Error(incomplete)
    const hash = await hashPdf(blob, cancel)
    if ((checksum || expected) && hash !== (checksum || expected)) throw Error(changed)
    return { online: true, hash, size: blob.size, chunkSize,
      readChunk: index => blob.slice(index * chunkSize, (index + 1) * chunkSize).arrayBuffer() }
  }
  if (!checksum || !Number.isSafeInteger(size) || size <= chunkSize) {
    return whole(await drive.download(id, signal), signal)
  }

  // Probe once before PDF.js asks for both ends concurrently. If the server
  // sends a whole response, do not start a second full download of the tail.
  const first = await drive.download(id, signal, 'bytes=0-' + (chunkSize - 1))
  if (first.status === 200) return whole(first, signal)
  const etag = first.headers.get('ETag')
  const cache = new Map()
  async function block(index, cancel, initial) {
    const start = index * chunkSize
    const end = Math.min(start + chunkSize, size) - 1
    const response = initial || await drive.download(id, cancel, 'bytes=' + start + '-' + end)
    // Content-Range and ETag aren't always exposed in a cross-origin response.
    const range = response.headers.get('Content-Range')
    if (response.status !== 206 || (range && range !== 'bytes ' + start + '-' + end + '/' + size) ||
        (etag && response.headers.get('ETag') && response.headers.get('ETag') !== etag)) {
      await response.body?.cancel()
      throw Error(changed)
    }
    const bytes = await response.arrayBuffer()
    cancel?.throwIfAborted()
    if (bytes.byteLength !== end - start + 1) throw Error(incomplete)
    return bytes
  }
  cache.set(0, await block(0, signal, first))
  return {
    online: true, size, hash: checksum, chunkSize,
    async readChunk(index, cancel) {
      cancel?.throwIfAborted()
      if (!Number.isSafeInteger(index) || index < 0 || index * chunkSize >= size) throw RangeError('Invalid PDF chunk')
      const bytes = cache.get(index) || await block(index, cancel)
      // Reuse the cover and page tree across inspection and rendering. Keep
      // at most 4 MiB here and give the worker a transferable copy.
      cache.delete(index)
      cache.set(index, bytes)
      if (cache.size > 8) cache.delete(cache.keys().next().value)
      return bytes.slice(0)
    },
  }
}
