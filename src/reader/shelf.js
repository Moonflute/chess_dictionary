import { emptyIndex, recordOpening, syncBank } from '../bank/store.js'
import { legacyPractice } from '../learning/openings.js'
import { clientId } from '../access/owner.js'
import { temporary } from '../access/librarySession.js'
import { installCatalog, loadCatalog } from '../access/catalogAccess.js'
import { pickPdf } from './drive.js'
import { discoverBooks, folderAdditions, newLinks, readFolders, saveFolder, savePicked } from './folders.js'
import { synchronize } from './sync.js'
import { samples } from './samples.js'
import { locationOf, pageChange, patchFields, startingBoard, titleOf, valueOf } from './study.js'
import { labelKey, mergeLabels, withLabels } from './organization.js'
import { downloadBatch, downloadRows } from './bulk.js'
import { cachedPdf, onlinePdf } from './onlinePdf.js'

// Drive can omit checksums in a folder listing. Once two downloads have
// proved identical, remember both IDs locally even on later index refreshes.
function includeSource(book, fileId) {
  if (!fileId || book.fileId === fileId || book.duplicateFileIds?.includes(fileId)) return book
  if (!book.fileId) return { ...book, fileId }
  return { ...book, duplicateFileIds: [...(book.duplicateFileIds || []), fileId] }
}

export class Shelf {
  constructor(session) {
    const { drive, user, storage } = session
    this.session = session
    this.drive = drive
    this.storage = storage
    this.device = storage.device
    this.cached = new Set(storage.fileIds)
    this.pdfMemory = new Map()
    this.cacheQueue = new Map()
    const labels = storage.labels?.values || {}
    this.state = {
      cacheBooks: storage.cacheBooks || new Map(), caching: null,
      workbooks: storage.workbooks || emptyIndex(), problemLog: storage.problemLog || emptyIndex(), openingLog: storage.openingLog || emptyIndex(),
      labels, labelsDirty: storage.labels?.dirty || false,
      catalog: null, catalogBusy: '', catalogError: '',
      books: [...storage.books.map(book => withLabels(book, labels)), ...samples.filter(s => !storage.books.some(b => b.id === s.id))],
      folders: storage.folders || [], newBookIds: storage.newBookIds || [], checkingFolders: false, folderError: '',
      connected: !!drive?.token, connecting: false, until: session.until || 0,
      config: { clientId, apiKey: storage.apiKey || '' },
      account: user.displayName || 'Google Drive', message: '', error: session.warning || '', busy: '', syncing: false,
    }
  }

  listeners = new Set()
  retryAt = 0
  retryCount = 0
  snapshot = () => this.state
  subscribe = fn => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  set = patch => {
    if ('reader' in patch && patch.reader?.file !== this.state.reader?.file) {
      this.state.reader?.file.prepared?.destroy()?.catch(() => {})
    }
    if (patch.newBookIds || patch.folders) {
      this.storage.saveFolders?.(patch.folders || this.state.folders, patch.newBookIds || this.state.newBookIds)
        .catch(() => {})
    }
    this.state = { ...this.state, ...patch }
    this.listeners.forEach(fn => fn())
  }
  sessionChanged = () => {
    const { drive, until, warning } = this.session
    const changed = drive !== this.drive
    this.drive = drive
    if (!drive) {
      this.pdfMemory.clear()
      // Pending downloads must never reuse a closed Drive session.
      for (const id of this.cacheQueue.keys()) this.cacheQueue.set(id, null)
    }
    this.set({ until, connected: !!drive?.token, error: warning || '',
      ...(changed && { syncing: false, syncError: '', folderError: '', checkingFolders: false }) })
    if (changed && drive) {
      this.retryAt = 0
      this.studyPack()
      this.refreshLibrary()
      this.fillNext()
    } else if (changed) this.maintainConnection()
  }
  reconnect = () => this.connectDrive('manual')
  canRestore = () => navigator.onLine && !document.hidden

  // Run on every screen, including an uncached PDF and the problem bank.
  // Focus and visibility can both fire when an OAuth popup closes.
  maintainConnection(gesture = false) {
    if (this.connection || !this.session.until || (this.drive && !this.session.renewalDue) || !this.canRestore()) return
    const retryBlocked = gesture && this.state.popupBlocked
    if (!retryBlocked && Date.now() < this.retryAt) return
    this.retryAt = Infinity
    return this.connectDrive(retryBlocked ? 'gesture' : 'auto')
  }
  connectDrive(mode) {
    if (!this.connection) this.connection = this.tryConnection(mode).finally(() => {
      this.connection = null
      this.set({ connecting: false })
    })
    return this.connection
  }
  async tryConnection(mode) {
    const automatic = mode === 'auto' || mode === 'gesture'
    this.set({ connecting: true, ...(!automatic && { error: '' }) })
    try {
      if (automatic) await this.session.restoreConnection(this.canRestore, mode === 'gesture')
      else await this.session.reconnect(mode === 'manual')
      if (!this.canRestore()) this.retryAt = 0
      if (this.drive?.token) {
        this.retryAt = this.session.renewalDue ? Math.min(this.drive.expiresAt, Date.now() + 60000) : 0
        this.retryCount = 0
        this.set({ popupBlocked: false })
      }
      return !!this.drive?.token
    } catch (error) {
      if (!automatic) this.set({ error: error.message })
      else if (temporary(error)) {
        // Back off after network errors. A blocked window or required consent
        // must never open repeatedly from the one-minute sync timer.
        this.retryCount++
        if (this.retryCount <= 3) this.retryAt = Date.now() + 60000 * 2 ** (this.retryCount - 1)
      } else this.set({ popupBlocked: !!error.popupBlocked })
      return false
    }
  }
  find = id => this.state.books.find(book => book.id === id)
  library() {
    const { books, folders, catalog } = this.state
    const available = catalog ? books : books.filter(book => !book.sample)
    return [...available, ...newLinks(available, folders).map(book => withLabels(book, this.state.labels))]
  }
  pending = () => this.state.labelsDirty || this.dirty().length > 0 ||
    this.state.workbooks.dirty.length > 0 || this.state.problemLog.dirty.length > 0 || this.state.openingLog.dirty.length > 0

  async saveLabels(labels, dirty) {
    this.set({ labels, labelsDirty: dirty, books: this.state.books.map(book => withLabels(book, labels)) })
    try { await this.storage.saveLabels({ values: labels, dirty }) }
    catch {
      this.set({ storageError: '도서 정리 정보를 저장하지 못했어요. 기기 저장 공간을 확인하세요.' })
    }
  }

  receiveLabels(incoming) {
    return this.saveLabels(mergeLabels(this.state.labels, incoming), this.state.labelsDirty)
  }

  organize(edits) {
    let labels = this.state.labels
    for (const [book, changes] of edits) {
      if (!book.linked) {
        this.change(book.id, changes)
        continue
      }
      const next = patchFields(book, changes)
      labels = { ...labels, [labelKey(book)]: next.fields }
    }
    if (labels !== this.state.labels) {
      this.saveLabels(labels, true)
      this.schedule()
    }
  }

  // A missing or damaged optional opening pack must never block personal PDFs.
  async studyPack(file) {
    if (this.state.catalogBusy || this.state.catalog) return
    const drive = this.drive
    this.set({ catalogBusy: file ? '학습 자료를 등록하고 있어요…' : '저장한 학습 자료를 확인하고 있어요…', catalogError: '' })
    try {
      const catalog = file ? await installCatalog(drive, file, this.storage) : await loadCatalog(drive, this.storage)
      if (drive === this.drive) {
        const key = 'legacy:'+this.device
        if (catalog && this.storage.practice && !this.state.openingLog.fields[key]) {
          const records = legacyPractice(this.storage.practice,catalog.data.guides)
          if (Object.keys(records).length) recordOpening(this,key,records)
        }
        this.set({ catalog })
      }
    } catch (error) {
      if (drive === this.drive) this.set({ catalogError: error.message })
    } finally {
      this.set({ catalogBusy: '' })
      if (drive !== this.drive) this.studyPack()
    }
  }
  dirty = () => this.state.books.filter(b => b.dirty).map(b => b.id)
  file = id => this.storage.getFile(id)

  replace(book) {
    const books = this.state.books
    this.set({ books: this.find(book.id) ? books.map(b => b.id === book.id ? book : b) : [book, ...books] })
  }

  persist = async (book, file) => {
    book = withLabels(book, this.state.labels)
    this.replace(book)
    try { await this.storage.saveBook(book, file) }
    catch (error) {
      this.set({ storageError: '기기에 저장하지 못했습니다. 남은 공간을 확인하고 탭을 닫기 전에 기록을 내보내세요.' })
      throw error
    }
  }

  change(id, changes) {
    const book = this.find(id)
    const next = { ...patchFields(book, changes), dirty: true }
    this.persist(next).catch(() => {})
    this.schedule()
  }

  go(id, page, offset) {
    this.change(id, pageChange(this.find(id), page, offset))
  }

  async importFile(file, name, fileId) {
    if (!file || (!/\.pdf$/i.test(name) && file.type !== 'application/pdf')) throw Error('PDF 파일만 추가할 수 있습니다.')
    const { inspectPdf } = await import('./pdf.js')
    const info = await inspectPdf(file)
    const known = this.find(info.id)
    const book = known || { ...info, name: name.replace(/\.pdf$/i, '') || '제목 없음', fields: {} }
    const next = { ...patchFields(includeSource(book, fileId), { hidden: false }), bytes: file.size, dirty: true }
    // Commit the PDF and its metadata atomically before advertising it on the shelf.
    this.stopCache(next.id)
    try { await this.storage.saveBook(next, file) }
    catch { throw Error('PDF를 기기에 저장할 수 없습니다. 브라우저 저장 공간을 확인하세요.') }
    this.cached.add(next.id)
    this.replace(next)
    this.schedule()
    return next
  }

  async add(files) {
    const errors = []
    const added = []
    for (const file of files) {
      this.set({ busy: file.name + ' 추가 중…' })
      try { added.push(await this.importFile(file, file.name)) }
      catch (error) { errors.push(file.name + ' · ' + error.message) }
    }
    this.set({ busy: '', error: errors.join(' / '), message: added.length ? added.length + '권을 서재에 등록했습니다.' : '' })
  }

  async pick() {
    this.set({ busy: 'Drive에서 PDF 선택 중…', error: '', message: '' })
    try {
      const picked = await pickPdf(this.drive, this.state.config)
      if (!picked?.length) return
      const files = []
      const errors = []
      for (const [i, item] of picked.entries()) {
        if (!this.drive?.token) return
        this.set({ busy: 'Drive PDF 가져오는 중… ' + (i + 1) + ' / ' + picked.length })
        try {
          const meta = await this.drive.pdfInfo(item.id)
          const existing = this.state.books.find(book => book.fileId === item.id || book.id === meta.sha256Checksum)
          if (existing && valueOf(existing, 'hidden')) this.change(existing.id, { hidden: false })
          files.push({ fileId: item.id, name: item.name.replace(/\.pdf$/i, '') || '제목 없음',
            bytes: Number(meta.size) || 0, hash: meta.sha256Checksum })
        } catch (error) { errors.push(item.name + ' · ' + error.message) }
      }
      const saved = await savePicked(this.drive, files, this.library())
      if (saved && !this.state.folders.some(folder => folder.indexId === saved.indexId)) {
        this.set({ folders: [saved, ...this.state.folders] })
      }
      const count = files.length
      this.set(errors.length ? { error: count + '권 등록, ' + errors.length + '권 실패. ' + errors[0] }
        : { message: count + '권을 서재에 등록했습니다.' })
    } catch (error) {
      this.set({ error: error.message })
    } finally { this.set({ busy: '' }) }
  }

  async importFolder(folder) {
    const saved = await saveFolder(this.drive, folder)
    const folders = [saved, ...this.state.folders.filter(f => f.root !== saved.root)]
    const added = newLinks(this.library(), [folder]).length
    this.set({ folders, error: '', folderError: '', message: folder.name + ' · ' +
      (added ? added + '권을 새로 추가했습니다.' : '도서 목록을 새로고침했습니다.') })
  }

  downloadRows(folder) {
    return downloadRows(this.state, this.cached, folder)
  }

  // Automatic updates only mark arrivals on the shelf. Offline copies are opt-in.
  updateFolderIndex(folders, knownBooks = this.state.books) {
    const previous = this.state.folders
    if (folders.length === previous.length && folders.every((f, i) => f === previous[i])) return
    const added = folderAdditions(knownBooks, previous, folders)
    const pending = new Set([...this.state.newBookIds, ...added.map(file => file.fileId)])
    const available = downloadRows({ ...this.state, folders }, this.cached)
    const newBookIds = available.filter(row => !row.cached && pending.has(row.fileId)).map(row => row.fileId)
    this.set({ folders, newBookIds })
  }

  reviewedBooks(ids) {
    const newBookIds = this.state.newBookIds.filter(id => !ids.has(id))
    if (newBookIds.length !== this.state.newBookIds.length) this.set({ newBookIds })
  }

  // Only an explicit offline save should write a Drive PDF to the files store.
  async fetchBook({ fileId, name, hash, parent, bytes }, { signal, direct = false, report } = {}) {
    const drive = parent ? this.drive?.folderReader : this.drive
    if (!drive?.token) throw Object.assign(Error('Drive 읽기 권한을 다시 연결하세요.'), { stopBatch: true })
    const { inspectPdf } = await import('./pdf.js')
    const file = await drive.downloadPdf(fileId, parent, signal, report && ((received, total) =>
      report({ phase: '다운로드 중', received, bytes: total || bytes })))
    signal?.throwIfAborted()
    report?.({ phase: 'PDF 확인 중', received: file.size, bytes: file.size })
    const info = await inspectPdf(file, signal)
    signal?.throwIfAborted()
    if (!drive.token) throw Object.assign(Error('Drive 연결이 만료됐어요.'), { stopBatch: true })
    if (hash && info.id !== hash) throw Error('Drive의 PDF가 변경되었습니다. 폴더를 다시 불러오거나 새 책으로 추가하세요.')
    const known = this.find(info.id)
    const book = withLabels(known ? { ...includeSource(known, fileId), cover: info.cover, bytes: file.size }
      : { ...info, name, fileId, parent, bytes: file.size, fields: {}, dirty: direct }, this.state.labels)
    report?.({ phase: '기기에 저장 중', received: file.size, bytes: file.size })
    this.stopCache(book.id)
    try { await this.storage.saveBook(book, file) }
    catch { throw Object.assign(Error('PDF를 저장하지 못했어요. 기기 저장 공간을 확인하세요.'), { stopBatch: true }) }
    this.cached.add(book.id)
    this.reviewedBooks(new Set([fileId]))
    // Sync may have merged newer annotations while the PDF was being encrypted.
    const current = this.find(book.id)
    this.replace(withLabels(current !== known ? includeSource(current, fileId) : book, this.state.labels))
    if (book.dirty) this.schedule()
    return { file, id: book.id }
  }

  async downloadMany(rows, direct, signal, progress) {
    const drive = this.drive
    if (rows.some(row => row.parent)) await drive.connectFolder()
    signal.throwIfAborted()
    return downloadBatch(rows, (row, report) => this.cached.has(row.hash) ? null :
      this.fetchBook(row, { signal, direct, report }), signal, progress)
  }

  // Include hidden and legacy copies. A local import awaiting upload may be
  // the only copy of its PDF, so it is never a candidate for removal.
  offlineRows() {
    return this.state.books.filter(book => !book.sample && book.fileId && this.cached.has(book.id))
      .map(book => ({ id: book.id, title: titleOf(book), bytes: book.bytes, hidden: !!valueOf(book, 'hidden') }))
  }

  async removeCopies(requested) {
    const wanted = new Set(requested)
    const ids = this.offlineRows().filter(row => wanted.has(row.id) && row.id !== this.state.reader?.id)
      .map(row => row.id)
    if (!ids.length) return 0
    await this.storage.removeCopies(ids)
    this.pdfMemory.clear()
    await this.refreshCache()
    for (const id of ids) this.cached.delete(id)
    this.set({ message: '이 기기에서 PDF ' + ids.length + '권을 삭제했어요. Drive 원본과 학습 기록은 그대로예요.' })
    return ids.length
  }

  pdfConnection = async parent => {
    if (!this.drive && this.connection) await this.connection
    return parent ? this.drive?.folderReader : this.drive
  }

  async onlineBook({ fileId, name, parent, hash }, signal, reading = false) {
    const drive = parent ? this.drive?.folderReader : this.drive
    if (!drive?.token) throw Error('Drive 읽기 권한을 다시 연결하세요.')
    // Load the renderer while waiting for Drive. A full workbook scan must
    // not fill the cache or evict books the owner has actually been reading.
    const inspect = !this.find(hash)
    const [file, renderer] = await Promise.all([
      onlinePdf(drive, fileId, parent, hash, signal, {
        inspect, reconnect: this.pdfConnection, ...(reading && { disk: this.storage.pdfCache, memory: this.pdfMemory }),
      }),
      inspect && import('./pdf.js'),
    ])
    let info
    if (!this.find(file.hash)) {
      // New references need a page count and cover. Inspect the same range
      // source used by the viewer without downloading another copy.
      const { inspectPdf } = renderer || await import('./pdf.js')
      info = await inspectPdf(file, signal)
    }
    if (signal?.aborted || !drive.token) file.prepared?.destroy()?.catch(() => {})
    signal?.throwIfAborted()
    if (!drive.token) throw Error('Drive를 다시 연결하세요.')
    const existing = this.find(file.hash)
    const book = existing ? includeSource(existing, fileId)
      : withLabels({ ...info, fileId, parent, name, bytes: file.size, fields: {} }, this.state.labels)
    if (book !== existing) this.replace(book)
    this.reviewedBooks(new Set([fileId]))
    return { book, file }
  }

  parentOf(book) {
    return this.state.folders.flatMap(f => f.files).find(f => f.fileId === book.fileId)?.parent || book.parent
  }

  async refreshCache() {
    if (!this.storage.pdfCache) return
    try {
      const cacheBooks = await this.storage.pdfCache.books()
      this.set({ cacheBooks })
      return cacheBooks
    } catch { /* Unavailable cache storage must not block a Drive read. */ }
  }

  stopCache(id) {
    if (id) this.cacheQueue.delete(id)
    else this.cacheQueue.clear()
    if (!id || this.state.caching === id) this.cacheTask?.abort()
  }

  async resetCache(enabled) {
    this.stopCache()
    await this.storage.pdfCache.reset(enabled)
    this.pdfMemory.clear()
    this.set({ cacheBooks: new Map() })
  }

  // Keep completing opened books when the reader returns to the shelf.
  // Never start a download for a book the user has only seen in the index.
  queueCache(id, file) {
    if (!file.fill || this.cached.has(id) || this.state.caching === id) return
    this.cacheQueue.set(id, file)
    this.fillNext()
  }

  async fillNext() {
    if (this.cacheTask || !this.cacheQueue.size || !this.drive?.token || !navigator.onLine) return
    const drive = this.drive
    const [id, file] = this.cacheQueue.entries().next().value
    this.cacheQueue.delete(id)
    const task = this.cacheTask = new AbortController()
    this.set({ caching: id })
    try {
      // Give the current page priority over the remaining PDF.
      await new Promise(resolve => setTimeout(resolve, 600))
      task.signal.throwIfAborted()
      const source = file || await this.localPdf(this.find(id))
      await source?.fill?.(task.signal)
    } catch {
      // Resume the same book on a network/session change. Do not loop on
      // permission, content, storage or other persistent failures.
      if (!task.signal.aborted && (!navigator.onLine || this.drive !== drive)) this.cacheQueue.set(id, null)
    }
    finally {
      await this.refreshCache()
      this.cacheTask = null
      this.set({ caching: null })
      this.fillNext()
    }
  }

  async localPdf(book) {
    const layout = (await this.refreshCache())?.get(book.id)
    if (!layout) return null
    return cachedPdf(this.storage.pdfCache, book.id, layout, async signal => {
      // Only a missing range may wait for an already running reconnection.
      const parent = this.parentOf(book)
      const drive = await this.pdfConnection(parent)
      signal?.throwIfAborted()
      if (!drive?.token || !navigator.onLine) throw Error('이 부분은 아직 저장되지 않았어요. Drive를 연결해 주세요.')
      return onlinePdf(drive, book.fileId, parent, book.id, signal,
        { disk: this.storage.pdfCache, memory: this.pdfMemory, reconnect: this.pdfConnection })
    }).catch(() => null)
  }

  async retryOnline(signal) {
    const reader = this.state.reader
    const book = this.find(reader.id)
    const parent = this.parentOf(book)
    if (!this.drive && !await this.reconnect()) throw Error('Drive를 다시 연결하세요.')
    signal.throwIfAborted()
    if (parent) await this.drive.connectFolder()
    signal.throwIfAborted()
    const { file } = await this.onlineBook({ ...book, parent, hash: book.id }, signal, true)
    if (this.state.reader === reader) {
      this.set({ reader: { ...reader, file, attempt: (reader.attempt || 0) + 1 } })
      this.queueCache(book.id, file)
    }
  }

  async open(id, allowFolder = false, targetPage) {
    if (this.state.busy || this.state.loading) return
    const task = new AbortController()
    this.set({ busy: '책을 여는 중…', error: '', message: '', needPdf: null })
    try {
      if (allowFolder && this.drive) await this.drive.connectFolder()
      const book = this.find(id) || this.library().find(b => b.id === id)
      if (!book) throw Error('도서 목록이 바뀌었습니다. 다시 선택하세요.')
      let file
      if (book.sample) {
        file = this.state.catalog.sampleFile(id)
      } else {
        // Keep the book click's user activation for GIS, especially in Safari.
        // Local books must never wait on Google or trigger an OAuth popup.
        if (!book.linked && book.fileId && !this.cached.has(id)) file = await this.localPdf(book)
        const onlineOnly = !file && book.fileId && !this.cached.has(id) && !this.drive && this.session.until && navigator.onLine
        if (onlineOnly) {
          this.set({ busy: 'Drive에 연결하는 중…', cancelOpen: () => task.abort() })
          await this.connectDrive('book')
          task.signal.throwIfAborted()
        }
        if (!file && !book.linked) file = await this.storage.getFile(id, { forReading: true })
        if (!file) {
          this.cached.delete(id)
          const parent = this.parentOf(book)
          if (!book.fileId) throw Error('이 기기의 PDF를 찾을 수 없어요. 원본을 다시 추가하세요.')
          if (!this.drive || (parent && !this.drive.folderReader)) return this.set({ needPdf: { ...book, targetPage } })
          this.set({ busy: 'Drive에서 책을 여는 중…', cancelOpen: () => task.abort() })
          const loaded = await this.onlineBook({ ...book, parent, hash: book.linked ? book.hash : book.id }, task.signal, true)
          id = loaded.book.id
          file = loaded.file
        } else if (!file.fromCache) this.cached.add(id)
      }
      const latest = this.find(id)
      const current = targetPage && targetPage <= latest.count ? { page: targetPage, offset: 0 } : locationOf(latest)
      const key = 'board:' + current.page
      // A local reopen must not timestamp the old reading point over
      // a newer position still arriving from another device.
      if (!file.fromCache || targetPage || !valueOf(latest, 'current')) {
        this.change(id, { current, ...(valueOf(latest, 'boardEnabled') !== false && !valueOf(latest, key) && { [key]: startingBoard }) })
      }
      this.set({ reader: { id, file } })
      this.queueCache(id, file)
      if (file.fromCache && !this.drive) this.refreshLibrary()
    } catch (error) {
      if (!task.signal.aborted) this.set({ error: error instanceof TypeError
        ? 'Drive에 연결할 수 없어요. 인터넷 연결을 확인하고 다시 열어 주세요.' : error.message })
    } finally { this.set({ busy: '', cancelOpen: null }) }
  }

  schedule() {
    if (!this.drive?.token) return
    clearTimeout(this.timer)
    this.timer = setTimeout(this.sync, 1400)
  }

  visitLibrary() {
    this.inLibrary = true
    if (!this.drive && !this.state.popupBlocked && !this.connection) this.retryAt = 0
    this.refreshCache()
    this.refreshLibrary()
    return () => { this.inLibrary = false }
  }

  refreshLibrary = () => {
    const restoring = this.maintainConnection()
    if (!this.drive) return restoring
    this.checkOnSync = true
    return this.sync()
  }

  // Only a direct click may start an OAuth popup. Silent visits can use
  // existing grants, and keep the previous shelf if any scan fails.
  async checkFolders(connect = false) {
    const { drive } = this
    const folders = this.state.folders.filter(folder => !folder.picked)
    if (!drive?.token || this.state.checkingFolders || !folders.length) return
    if (!drive.folderReader && !connect) return
    this.set({ checkingFolders: true, folderError: '' })
    try {
      const reader = connect ? await drive.connectFolder() : drive.folderReader
      const failed = []
      for (const saved of folders) {
        if (!drive.token || !reader.token) break
        try {
          const updated = await discoverBooks(drive, reader, saved)
          if (updated === saved || !drive.token || !this.state.folders.includes(saved)) continue
          this.updateFolderIndex(this.state.folders.map(f => f === saved ? updated : f))
        } catch { failed.push(saved.name) }
      }
      if (this.drive !== drive) return
      if (failed.length) this.set({ folderError: failed.join(', ') + ' 폴더를 확인하지 못했어요. 기존 목록은 유지됩니다.' })
    } catch (error) {
      if (this.drive === drive) this.set({ folderError: error.message })
    } finally { if (this.drive === drive) this.set({ checkingFolders: false }) }
  }

  sync = async () => {
    const drive = this.drive
    if (!drive?.token || this.state.syncing || !navigator.onLine) return
    this.set({ syncing: true, syncError: '' })
    try {
      const knownBooks = this.state.books
      const folder = await synchronize(drive, this.device, this)
      if (this.drive !== drive) return
      const current = this.state.folders
      const folders = await readFolders(drive, current)
      if (this.drive !== drive) return
      if (current === this.state.folders) this.updateFolderIndex(folders, knownBooks)
      if (this.storage.saveBank) await syncBank(this, drive)
      if (this.drive !== drive) return
      this.set({ folder, synced: Date.now() })
      if (this.checkOnSync) {
        this.checkOnSync = false
        void this.checkFolders()
      }
      if (this.pending()) this.schedule()
    } catch (error) {
      if (this.drive !== drive) return
      this.set({ syncError: error.message })
    } finally {
      if (this.drive === drive) this.set({ syncing: false })
    }
  }

  monitor() {
    const events = new AbortController()
    this.session.addEventListener('change', this.sessionChanged, { signal: events.signal })
    if (this.drive !== this.session.drive) this.sessionChanged()
    this.studyPack()
    const tick = () => {
      if (document.hidden) return
      this.maintainConnection()
      this.sync()
    }
    const resume = event => {
      if (event.type === 'online') {
        this.retryAt = 0
        this.retryCount = 0
      }
      if (document.hidden) return
      this.fillNext()
      if (this.inLibrary) this.checkOnSync = true
      tick()
    }
    const options = { signal: events.signal }
    window.addEventListener('online', resume, options)
    window.addEventListener('focus', resume, options)
    document.addEventListener('visibilitychange', resume, options)
    tick()
    const interval = setInterval(tick, 60000)
    return () => {
      clearTimeout(this.timer)
      clearInterval(interval)
      events.abort()
      this.stopCache()
      this.state.cancelOpen?.()
      this.state.reader?.file.prepared?.destroy()?.catch(() => {})
    }
  }
}
