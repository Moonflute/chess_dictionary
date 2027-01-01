// The library key is non-extractable. Keeping it across visits requires the
// owner's explicit device opt-in. Google grants use a separate wrapping key.
const random = size => crypto.getRandomValues(new Uint8Array(size))
const encode = value => new TextEncoder().encode(value)
const chunkSize = 1024 * 1024

export async function localKey(drive, id) {
  let bytes, keyId = id
  if (id) {
    bytes = new Uint8Array(await (await drive.download(id)).arrayBuffer())
  } else {
    bytes = random(32)
    const created = await drive.savePrivate(crypto.randomUUID(), new Blob([bytes]))
    keyId = created.id
  }
  if (!keyId || bytes.length !== 32) throw Error('이 기기의 보호 키를 확인할 수 없습니다.')
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
  bytes.fill(0)
  return { key, keyId }
}

async function seal(key, name, bytes) {
  const iv = random(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode(name) }, key, bytes)
  return { iv, data }
}

function open(key, name, { iv, data }) {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encode(name) }, key, data)
}

export { seal as sealBytes, open as openBytes }

export function sealRecord(key, name, value) {
  return seal(key, name, encode(JSON.stringify(value)))
}

export async function openRecord(key, name, record) {
  return JSON.parse(new TextDecoder().decode(await open(key, name, record)))
}

// Limit temporary buffers when reading a large PDF on a phone. Bind each
// chunk to its document, index and total count to reject swapped/truncated PDFs.
export async function sealFile(key, id, file) {
  const count = Math.ceil(file.size / chunkSize)
  const chunks = []
  for (let i = 0; i < count; i++) {
    const part = await file.slice(i * chunkSize, (i + 1) * chunkSize).arrayBuffer()
    const { iv, data } = await seal(key, 'pdf:' + id + ':' + i + '/' + count, part)
    chunks.push({ iv, blob: new Blob([data]) })
  }
  return { chunks }
}

async function openChunk(key, id, chunks, index) {
  const { iv, blob } = chunks[index]
  const data = await blob.arrayBuffer()
  return open(key, 'pdf:' + id + ':' + index + '/' + chunks.length, { iv, data })
}

// IndexedDB returns Blob handles. Reading metadata must not materialize every
// encrypted page. The existing records use Web Crypto's default 16-byte GCM tag.
export function fileSource(key, id, { chunks }) {
  const tag = 16
  const last = chunks.length - 1
  const tail = chunks[last]?.blob.size - tag
  if (!(tail > 0 && tail <= chunkSize) || chunks.some(({ blob }, i) => i < last && blob.size !== chunkSize + tag)) {
    throw Error('기기에 저장된 PDF의 크기를 확인할 수 없습니다.')
  }
  return {
    size: last * chunkSize + tail,
    chunkSize,
    readChunk: index => openChunk(key, id, chunks, index),
  }
}

export async function openFile(key, id, { chunks }) {
  const parts = []
  for (let i = 0; i < chunks.length; i++) {
    const bytes = await openChunk(key, id, chunks, i)
    parts.push(new Blob([bytes]))
  }
  return new Blob(parts, { type: 'application/pdf' })
}
