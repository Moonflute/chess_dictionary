const MiB = 1024 * 1024

// A long trailer can make a range-based parser repeatedly start at the
// cross-reference table and scan to the next missing block. This hint only
// changes how bytes are delivered. PDF.js still parses the unmodified PDF.
function longTrailer(tail, size) {
  const text = new TextDecoder().decode(tail.subarray(-2048))
  const match = /^startxref\s+(\d+)\s+%%EOF/.exec(text.slice(text.lastIndexOf('startxref')))
  return match && Number(match[1]) > 0 && size - Number(match[1]) > 4 * MiB
}

// PDF.js may request hundreds of page dictionaries together. Keep a small
// number of Blob reads and authenticated decryptions in flight on a phone.
export async function pdfSource(file, signal) {
  const { size, chunkSize = MiB } = file
  const last = Math.ceil(size / chunkSize) - 1
  const waiting = []
  let active = 0
  async function block(index) {
    if (active < 4) active++
    else await new Promise(resolve => waiting.push(resolve))
    try {
      signal.throwIfAborted()
      const buffer = await (file.readChunk ? file.readChunk(index, signal)
        : file.slice(index * chunkSize, (index + 1) * chunkSize).arrayBuffer())
      signal.throwIfAborted()
      return new Uint8Array(buffer)
    } finally {
      if (waiting.length) waiting.shift()()
      else active--
    }
  }
  if (last <= 0) return { data: await block(0) }

  // Both ends are needed to locate the page tree. Reuse the prefetched
  // blocks once, as PDF.js takes ownership of the buffers it receives.
  const [head, tail] = await Promise.all([block(0), block(last)])
  const initial = new Map([[0, head], [last, tail]])
  async function take(index) {
    const bytes = initial.get(index)
    if (!bytes) return block(index)
    initial.delete(index)
    return bytes
  }
  async function read(begin, end) {
    signal.throwIfAborted()
    const first = Math.floor(begin / chunkSize)
    const stop = Math.ceil(end / chunkSize)
    if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin < 0 || end > size || begin >= end) {
      throw RangeError('Invalid PDF range')
    }
    if (first + 1 === stop && begin === first * chunkSize && end === Math.min(stop * chunkSize, size)) {
      return take(first)
    }
    const result = new Uint8Array(end - begin)
    await Promise.all(Array.from({ length: stop - first }, async (_, offset) => {
      const index = first + offset
      const bytes = await take(index)
      const start = index * chunkSize
      result.set(bytes.subarray(Math.max(0, begin - start), end - start), Math.max(0, start - begin))
    }))
    return result
  }

  const sequential = !file.online && longTrailer(tail, size)
  // Bound the one-shot transfer. Larger books always use range reads.
  if (sequential && size <= 64 * MiB) return { data: await read(0, size) }
  const rangeChunkSize = sequential ? 8 * MiB : chunkSize
  return { size, rangeChunkSize, start: await read(0, rangeChunkSize), read }
}
