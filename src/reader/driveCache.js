import { openBytes, sealBytes } from '../access/sealed.js'
import { pageCache } from './pageCache.js'

// Cache records are encrypted with the unlocked library key. Their names
// bind the exact file hash, size, block layout and position in the PDF.
const MiB = 1024 * 1024
export const cacheLimit = 2 * 1024 * MiB
const prefix = 'drive-pdf:'
const sizeOf = entries => entries.reduce((sum, entry) => sum + entry.bytes, 0)

// Older versions kept only ranges requested by PDF.js. Recover the layout
// from those same names without decrypting an entire book at startup.
function cachedBooks(index) {
  const books = new Map()
  if (!index?.generation) return books
  for (const { name, bytes } of index.entries) {
    const match = /^drive-pdf:([a-f0-9]{64}):(\d+):(\d+):(\d+)$/.exec(name)
    if (!match) continue
    const [, hash, length, block, position] = match
    const size = Number(length), chunkSize = Number(block), i = Number(position)
    if (!Number.isSafeInteger(size) || size <= 0 || chunkSize !== 512 * 1024 ||
        i * chunkSize >= size || bytes !== Math.min(chunkSize, size - i * chunkSize) + 28) continue
    const book = books.get(hash) || { size, chunkSize, count: Math.ceil(size / chunkSize), saved: 0 }
    if (book.size !== size) continue
    book.saved++
    book.complete = book.saved === book.count
    books.set(hash, book)
  }
  return books
}

// Storage estimates include our existing cache. Leave room for progress,
// notes and other origin data without reserving any actual disk space.
async function cacheBudget(used, limit) {
  try {
    const storage = await globalThis.navigator?.storage?.estimate?.()
    const { quota, usage } = storage || {}
    if (Number.isFinite(quota) && quota > 0 && Number.isFinite(usage) && usage >= 0) {
      const reserve = Math.min(128 * MiB, quota / 5)
      return Math.max(0, Math.min(limit, used + quota - usage - reserve))
    }
  } catch { /* Estimates can be unavailable in private browsing. */ }
  return limit
}

// Bound by bytes, not the number of 512 KiB fragments. Discard a run of
// old entries together when storage pressure requires a larger reduction.
function evict(entries, table, bytes) {
  let count = 0
  while (bytes > 0 && count < entries.length) {
    const old = entries[count++]
    bytes -= old.bytes
    if (old.name.startsWith(prefix)) table.delete(old.name)
  }
  if (count) entries.splice(0, count)
}

// Mutate the index and encrypted values in one IDB transaction, including
// across tabs. Clearing the cache invalidates already running encryptions.
export function driveCache(key, readIndex, get, update, limit = cacheLimit) {
  function remove(index, table, match) {
    index.entries = index.entries.filter(entry => {
      if (!match(entry.name)) return true
      if (entry.name.startsWith(prefix)) table.delete(entry.name)
      return false
    })
  }
  return {
    async books() {
      return cachedBooks(await readIndex())
    },
    async status() {
      const index = await readIndex()
      return { enabled: !!index?.generation, bytes: sizeOf(index?.entries || []) }
    },
    reset(enabled) {
      return update((index, table) => {
        remove(index, table, () => true)
        index.generation = enabled ? crypto.randomUUID() : null
      })
    },
    forget(ids) {
      return update((index, table) => {
        remove(index, table, name => ids.some(id => name.startsWith(prefix + id + ':')))
      })
    },
    async forBook(hash, size, chunkSize) {
      const index = await readIndex()
      if (!index?.generation) return null
      // Only writers wait for the estimate. A cache hit or a Drive read
      // can proceed even while the browser is calculating origin usage.
      const budget = cacheBudget(sizeOf(index.entries), limit)
      let quotaExceeded = false
      const writes = new Map()
      const book = prefix + hash + ':'
      const chunk = book + size + ':' + chunkSize + ':'
      const names = new Set(index.entries.filter(entry => entry.name.startsWith(book)).map(entry => entry.name))
      // Keep a recently reopened book ahead of older ones during eviction.
      if (names.size) {
        update(current => {
          current.entries.sort((a, b) => Number(a.name.startsWith(book)) - Number(b.name.startsWith(book)))
        }).catch(() => {})
      }
      async function load(name) {
        return names.has(name) ? get(name) : null
      }
      async function save(name, value) {
        const bytes = value.data.byteLength + value.iv.byteLength
        const capacity = await budget
        if (quotaExceeded) return false
        let stored = false
        try {
          await update((current, table) => {
            if (current.generation !== index.generation) return
            const entries = current.entries
            if (bytes > capacity) {
              evict(entries, table, sizeOf(entries) - capacity)
              return
            }
            const previous = entries.findIndex(entry => entry.name === name)
            if (previous >= 0) entries.splice(previous, 1)
            evict(entries, table, sizeOf(entries) + bytes - capacity)
            entries.push({ name, bytes })
            table.put(value, name)
            stored = true
          })
          if (stored) names.add(name)
          return stored
        } catch (error) {
          if (error?.name !== 'QuotaExceededError' || quotaExceeded) throw error
          quotaExceeded = true
          // The failed transaction rolled back its evictions. Release
          // space separately so saving a note still has room to succeed.
          await update((current, table) => {
            if (current.generation === index.generation) evict(current.entries, table, 16 * MiB)
          })
          return false
        }
      }
      return {
        pageCache: pageCache(key, load, save, book + 'preview:'),
        has: i => names.has(chunk + i),
        async canFill() {
          return !quotaExceeded && size + Math.ceil(size / chunkSize) * 28 <= await budget &&
            (await readIndex())?.generation === index.generation
        },
        flush: () => Promise.all(writes.values()),
        async read(i) {
          try {
            const name = chunk + i
            const record = await get(name)
            if (!record) {
              names.delete(name)
              return null
            }
            const bytes = await openBytes(key, name, record)
            if (bytes.byteLength === Math.min(chunkSize, size - i * chunkSize)) return bytes
            names.delete(name)
            return null
          } catch {
            names.delete(chunk + i)
            return null
          }
        },
        write(i, bytes) {
          if (writes.has(i)) return writes.get(i)
          const name = chunk + i
          const saving = sealBytes(key, name, bytes).then(value => save(name, value))
            .catch(() => false).finally(() => writes.delete(i))
          writes.set(i, saving)
          return saving
        },
      }
    },
  }
}
