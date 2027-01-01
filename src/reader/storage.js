import { fileSource, localKey, openFile, openRecord, sealFile, sealRecord } from '../access/sealed.js'
import { openDevice, sealDevice } from '../access/deviceSession.js'
import { logoutStamp } from '../access/tabSession.js'
import { progressKey } from '../practice.js'
import { pageCache } from './pageCache.js'
import { driveCache } from './driveCache.js'

// Keep large PDF blobs out of the frequent progress transactions.
let db
function database() {
  if (!db) db = new Promise((resolve, reject) => {
    const request = indexedDB.open('chess-study-library', 1)
    request.onupgradeneeded = () => {
      for (const name of ['books', 'files', 'settings']) request.result.createObjectStore(name)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return db
}

async function run(stores, mode, operation) {
  const connection = await database()
  return new Promise((resolve, reject) => {
    const tx = connection.transaction(stores, mode)
    const request = operation(name => tx.objectStore(name))
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = () => reject(tx.error)
  })
}

const read = (store, id) => run(store, 'readonly', get => get(store).get(id))
const getSetting = key => read('settings', key)
export const putSetting = (key, value) => run('settings', 'readwrite', get => get('settings').put(value, key))

const cacheIndex = 'drivePdfCache'
export const cacheEnabled = async () => !!(await getSetting(cacheIndex))?.generation
function updateCache(change) {
  return run('settings', 'readwrite', get => {
    const table = get('settings')
    const request = table.get(cacheIndex)
    request.onsuccess = () => {
      const index = request.result || { entries: [] }
      change(index, table)
      table.put(index, cacheIndex)
    }
  })
}

// This non-exportable key only wraps short-lived Google credentials.
const tabKey = 'loginWrappingKey'
const deviceKey = 'trustedDevice'
export async function loginKey(create = false) {
  const existing = await getSetting(tabKey)
  if (existing || !create) return existing
  const key = await crypto.subtle.generateKey({ name:'AES-GCM',length:256 },false,['encrypt','decrypt'])
  try {
    await run('settings','readwrite',get=>get('settings').add(key,tabKey))
    return key
  } catch (error) {
    // A concurrent first sign-in in another tab may have installed its key.
    if (error.name !== 'ConstraintError') throw error
    return getSetting(tabKey)
  }
}

export const removeLoginKey = () => run('settings', 'readwrite', get => {
  get('settings').delete(tabKey)
  get('settings').delete(deviceKey)
})

export async function rememberedDevice(stamp) {
  const record = await getSetting(deviceKey)
  if (!record) return null
  const [id, owner] = await Promise.all([getSetting('vaultKeyId'), getSetting('owner')])
  const saved = await openDevice(record, id, stamp, owner)
  if (stamp !== logoutStamp()) return null
  if (!saved) await run('settings', 'readwrite', get => get('settings').delete(deviceKey))
  return saved
}

export function openLocalLibrary(saved) {
  return loadLibrary(saved.key, saved.keyId)
}

async function writeBook(key, book, file) {
  const record = await sealRecord(key, 'book:' + book.id, book)
  const encrypted = file && await sealFile(key, book.id, file)
  return run(file ? ['books', 'files'] : 'books', 'readwrite', get => {
    if (file) get('files').put(encrypted, book.id)
    get('books').put(record, book.id)
  })
}

// Called only after online Google owner validation. Previous versions stored
// unencrypted data. Migrate one book at a time in atomic transactions.
export function unlockStorage(drive, user) {
  // Two tabs opening the same empty library must agree on one key and device.
  const initialize = () => initializeStorage(drive, user)
  return navigator.locks ? navigator.locks.request('chess-study-library:unlock', initialize) : initialize()
}

async function initializeStorage(drive, user) {
  const owner = await getSetting('owner')
  if (owner && owner !== user.permissionId) throw Error('이 브라우저의 이전 기록은 다른 Google 계정에 연결되어 있습니다.')
  const storedId = await getSetting('vaultKeyId')
  const { key, keyId } = await localKey(drive, storedId)
  if (!storedId) await putSetting('vaultKeyId', keyId)
  await putSetting('owner', user.permissionId)
  return loadLibrary(key, keyId)
}

async function loadLibrary(key, keyId) {
  const pdfCache = driveCache(key, () => getSetting(cacheIndex), getSetting, updateCache)
  const device = await getSetting('device') || crypto.randomUUID()
  await putSetting('device', device)
  const config = await getSetting('config')
  const index = await getSetting('folderIndex')
  const snapshot = index && await openRecord(key, 'folders', index).catch(() => null)
  // Older installations stored just the array. Keep new book badges in the
  // same encrypted transaction as the index that caused them.
  const folders = Array.isArray(snapshot) ? snapshot : snapshot?.folders
  const newBookIds = snapshot?.newBookIds || []
  const labels = await getSetting('shelfLabels')
  const ids = await run('books', 'readonly', get => get('books').getAllKeys())
  const books = []
  async function readBook(id) {
    const record = await read('books', id)
    if (record.iv) return openRecord(key, 'book:' + id, record)
    const file = await read('files', id)
    await writeBook(key, record, file)
    return record
  }
  // Decrypt small groups of book records in parallel. Keep ordering stable
  // and avoid retaining another copy of the whole library on mobile.
  for (let i = 0; i < ids.length; i += 6) {
    books.push(...await Promise.all(ids.slice(i, i + 6).map(readBook)))
  }

  async function readBank(part) {
    const sealed = await getSetting(part)
    return sealed && openRecord(key, part, sealed)
  }
  const stored = await getSetting('practice')
  let practice = stored && await openRecord(key, 'practice', stored)
  if (!stored) {
    try { practice = localStorage.getItem(progressKey) } catch { /* No previous data. */ }
    if (practice) {
      await putSetting('practice', await sealRecord(key, 'practice', practice))
      localStorage.removeItem(progressKey)
    }
  }
  // Do not reorder async encryption of rapid keystrokes and page changes.
  let pending = Promise.resolve()
  function enqueue(task) {
    const result = pending.then(task)
    pending = result.catch(() => {})
    return result
  }
  return {
    books, device, apiKey: config?.apiKey, practice, folders, newBookIds,
    workbooks: await readBank('workbooks'), problemLog: await readBank('problemLog'), openingLog: await readBank('openingLog'),
    saveBank: (part, value) => enqueue(async () => putSetting(part, await sealRecord(key, part, value))),
    pageCache: pageCache(key, getSetting, putSetting), pdfCache, cacheBooks: await pdfCache.books().catch(() => new Map()),
    fileIds: await run('files', 'readonly', get => get('files').getAllKeys()),
    labels: labels && await openRecord(key, 'labels', labels),
    saveLabels: value => enqueue(async () => putSetting('shelfLabels', await sealRecord(key, 'labels', value))),
    async remember(stamp, user, until, grants) {
      const record = await sealDevice(key, keyId, stamp, user, until, grants)
      if (stamp !== logoutStamp()) return
      await putSetting(deviceKey, record)
    },
    // A reconnection must prove access to this same vault before any pending
    // edit can be uploaded. Keep the existing in-memory reader and write queue.
    async verifyDrive(drive) {
      const remote = await localKey(drive, keyId)
      const check = await sealRecord(key, 'vault-check', true)
      await openRecord(remote.key, 'vault-check', check)
    },
    saveFolders: (folders, newBookIds) => enqueue(async () =>
      putSetting('folderIndex', await sealRecord(key, 'folders', { folders, newBookIds }))),
    saveCatalog: async (id, file) => putSetting(id, await sealFile(key, id, file)),
    async getCatalog(id) {
      const file = await getSetting(id)
      return file && openFile(key, id, file)
    },
    flush: () => pending,
    saveBook: (book, file) => enqueue(async () => {
      await writeBook(key, book, file)
      if (file) await pdfCache.forget([book.id]).catch(() => {})
    }),
    // Delete the local PDF and its resume image together. The book (including
    // its Drive reference and possibly unsynced notes) stays intact.
    removeCopies: ids => enqueue(async () => {
      await pdfCache.forget(ids)
      await run(['files', 'settings'], 'readwrite', get => {
        for (const id of ids) {
          get('files').delete(id)
          get('settings').delete('reading-page:' + id)
        }
      })
    }),
    async fileSize(id) {
      const file = await read('files', id)
      return file ? fileSource(key, id, file).size : 0
    },
    async getFile(id, { forReading = false } = {}) {
      await pending
      const file = await read('files', id)
      if (!file) return null
      return forReading ? fileSource(key, id, file) : openFile(key, id, file)
    },
  }
}
