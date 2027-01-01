import { openBytes, sealBytes } from '../access/sealed.js'
import { pageCache } from './pageCache.js'

// Unlike offline copies these entries are usable only after Drive has
// confirmed the file is still private and its content hash still matches.
export const cacheLimit = 64 * 1024 * 1024
const prefix = 'drive-pdf:'
const sizeOf = entries => entries.reduce((sum, entry) => sum + entry.bytes, 0)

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
      const book = prefix + hash + ':'
      const chunk = book + size + ':' + chunkSize + ':'
      const names = new Set(index.entries.map(entry => entry.name))
      // Keep a recently reopened book ahead of older ones during eviction.
      if (index.entries.some(entry => entry.name.startsWith(book))) {
        update(current => {
          current.entries.sort((a, b) => Number(a.name.startsWith(book)) - Number(b.name.startsWith(book)))
        }).catch(() => {})
      }
      async function load(name) {
        return names.has(name) ? get(name) : null
      }
      async function save(name, value) {
        const bytes = value.data.byteLength + value.iv.byteLength
        if (bytes > limit) return
        await update((current, table) => {
          if (current.generation !== index.generation) return
          const entries = current.entries.filter(entry => entry.name !== name)
          let used = sizeOf(entries)
          while (used + bytes > limit || entries.length >= 512) {
            const old = entries.shift()
            used -= old.bytes
            if (old.name.startsWith(prefix)) table.delete(old.name)
          }
          current.entries = [...entries, { name, bytes }]
          table.put(value, name)
        })
        names.add(name)
      }
      return {
        pageCache: pageCache(key, load, save, book + 'preview:'),
        async read(i) {
          try {
            const name = chunk + i
            const record = await load(name)
            if (!record) return null
            const bytes = await openBytes(key, name, record)
            return bytes.byteLength === Math.min(chunkSize, size - i * chunkSize) ? bytes : null
          } catch { return null }
        },
        async write(i, bytes) {
          try {
            const name = chunk + i
            await save(name, await sealBytes(key, name, bytes))
          } catch { /* A full disk must not interrupt the reader. */ }
        },
      }
    },
  }
}
