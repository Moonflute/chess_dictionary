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

export async function openFile(key, id, { chunks }) {
  const parts = []
  for (const [i, { iv, blob }] of chunks.entries()) {
    const bytes = await open(key, 'pdf:' + id + ':' + i + '/' + chunks.length, { iv, data: await blob.arrayBuffer() })
    parts.push(new Blob([bytes]))
  }
  return new Blob(parts, { type: 'application/pdf' })
}
