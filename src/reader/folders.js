// A folder index contains references only. It lives in the owner's hidden
// appDataFolder so every device can show the shelf without reading every PDF.
const tag = 'pdf-folders-v1'
const pickedTag = 'pdf-picks-v1'
const directory = 'application/vnd.google-apps.folder'
const pdf = 'application/pdf'
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id)
const isPrivate = file => file.ownedByMe === true && !file.shared && !file.trashed
const isHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

export function folderId(text) {
  const value = text.trim()
  let id = value
  if (!validId(value)) {
    let url
    try { url = new URL(value) } catch { /* Invalid input has no folder ID. */ }
    if (url?.origin === 'https://drive.google.com' && !url.username && !url.password) {
      id = url.pathname === '/open' ? url.searchParams.get('id')
        : url.pathname.match(/^\/(?:drive\/(?:u\/\d+\/)?)?folders\/([\w-]+)\/?$/)?.[1]
    }
  }
  if (!validId(id) || id.length < 10) throw Error('Google Drive에서 폴더를 열고 폴더 링크를 복사해 붙여 넣으세요.')
  return id
}

export async function scanFolder(reader, root, nested, signal) {
  if (!validId(root) || root === 'root') throw Error('도서가 들어 있는 폴더를 선택하세요.')
  signal?.throwIfAborted()
  const folder = await reader.info(root, 'name,mimeType,trashed,ownedByMe,shared')
  if (folder.mimeType !== directory || folder.trashed) throw Error('PDF 파일 대신 폴더 링크를 입력하세요.')
  if (!isPrivate(folder)) throw Error('본인이 소유하고 공유하지 않은 폴더만 연결할 수 있습니다.')
  const queue = new Set([root])
  const files = []
  let excluded = 0
  for (const parent of queue) {
    signal?.throwIfAborted()
    const types = "mimeType = '" + pdf + "'" + (nested ? " or mimeType = '" + directory + "'" : '')
    const children = await reader.files({
      spaces: 'drive', q: "'" + parent + "' in parents and trashed = false and (" + types + ')',
      fields: 'id,name,ownedByMe,shared,mimeType,trashed,sha256Checksum,size,capabilities(canDownload)',
    }, signal)
    for (const file of children) {
      if (file.mimeType !== pdf && !(nested && file.mimeType === directory)) continue
      if (!isPrivate(file) || !validId(file.id)) { excluded++; continue }
      if (file.mimeType === directory) { queue.add(file.id); continue }
      if (file.capabilities?.canDownload === false || file.size === '0') { excluded++; continue }
      files.push({
        fileId: file.id, parent, name: file.name.replace(/\.pdf$/i, '') || '제목 없음',
        bytes: Number(file.size) || 0, hash: isHash(file.sha256Checksum) ? file.sha256Checksum : undefined,
      })
    }
  }
  files.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))
  return { folder: { root, name: folder.name, nested, files }, excluded }
}

export function newLinks(books, folders) {
  const ids = new Set(books.flatMap(b => [b.fileId, ...(b.duplicateFileIds || [])]))
  const hashes = new Set(books.map(b => b.hash || b.id))
  const links = []
  for (const folder of folders) {
    for (const file of folder.files) {
      if (ids.has(file.fileId) || (file.hash && hashes.has(file.hash))) continue
      ids.add(file.fileId)
      if (file.hash) hashes.add(file.hash)
      links.push({ ...file, id: 'link-' + file.fileId, linked: true, fields: {} })
    }
  }
  return links
}

// Compare against the last index on this device. A different device may
// already have written the new entries to Drive before our own scan runs.
// The first index of a newly connected folder is the baseline, not a batch
// of new arrivals.
export function folderAdditions(books, previous, next) {
  const roots = new Set(previous.map(folder => folder.root))
  const existing = [...books, ...previous.flatMap(folder => folder.files)]
  return newLinks(existing, next.filter(folder => roots.has(folder.root)))
}

function validFile(file) {
  return validId(file?.fileId) && typeof file.name === 'string' &&
    Number.isFinite(file.bytes) && (!file.hash || isHash(file.hash))
}

function validFolder(folder, root) {
  return validId(root) && folder?.root === root && typeof folder.name === 'string' &&
    !folder.picked && Array.isArray(folder.files) && folder.files.every(file => validFile(file) && validId(file.parent))
}

// Picker grants apply to individual files. These immutable lists never
// need a folder scan or a drive.readonly grant on another device.
function pickedIndex(id, version, files) {
  if (!Array.isArray(files) || !files.every(file => validFile(file) && !file.parent)) {
    throw Error('Drive 도서 목록을 확인할 수 없습니다.')
  }
  return { indexId: id, version, root: id, picked: true, files }
}

export async function savePicked(drive, files, books) {
  const additions = newLinks(books, [{ files }])
  if (!additions.length) return null
  const refs = additions.map(({ fileId, name, bytes, hash }) => ({ fileId, name, bytes, hash }))
  const data = new Blob([JSON.stringify(refs)], { type: 'application/octet-stream' })
  const { id, version } = await drive.savePrivate(pickedTag, data)
  return pickedIndex(id, version, refs)
}

export async function readFolders(drive, current) {
  const indexes = await drive.privateFiles(tag, pickedTag)
  const folders = []
  for (const { id, version, appProperties } of indexes) {
    const cached = current.find(f => f.indexId === id && f.version === version)
    if (cached) { folders.push(cached); continue }
    const data = await (await drive.download(id)).json()
    if (appProperties.chessPrivate === pickedTag) {
      folders.push(pickedIndex(id, version, data))
      continue
    }
    if (!validFolder(data, appProperties.root)) throw Error('Drive 폴더 목록을 확인할 수 없습니다.')
    folders.push({ ...data, indexId: id, version })
  }
  return folders
}

export async function saveFolder(drive, folder, previous) {
  const data = new Blob([JSON.stringify(folder)], { type: 'application/octet-stream' })
  const index = (await drive.privateFiles(tag)).find(f => f.appProperties.root === folder.root)
  // Another device or an explicit refresh may have changed the folder while
  // we were scanning. Do not replace its newer list with a stale snapshot.
  if (previous && (previous.indexId !== index?.id || previous.version !== index?.version)) return previous
  const result = index ? await drive.replace(index.id, data)
    : await drive.savePrivate(tag, data, { root: folder.root })
  return { ...folder, indexId: result.id, version: result.version }
}

// Automatic discovery is additive. Moving a file or losing permission must
// never erase a saved reference, PDF, progress, or the owner's annotations.
export async function discoverBooks(drive, reader, saved) {
  const { folder } = await scanFolder(reader, saved.root, saved.nested, reader.controller.signal)
  const known = new Set(saved.files.map(file => file.fileId))
  const additions = folder.files.filter(file => !known.has(file.fileId))
  if (!additions.length) return saved
  return saveFolder(drive, { ...folder, files: [...additions, ...saved.files] }, saved)
}
