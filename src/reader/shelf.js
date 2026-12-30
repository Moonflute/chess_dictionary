import { clientId } from '../access/owner.js'
import { installCatalog, loadCatalog } from '../access/catalogAccess.js'
import { pickPdf } from './drive.js'
import { discoverBooks, folderAdditions, newLinks, readFolders, saveFolder } from './folders.js'
import { synchronize } from './sync.js'
import { samples } from './samples.js'
import { locationOf, pageChange, patchFields, startingBoard, valueOf } from './study.js'
import { labelKey, mergeLabels, withLabels } from './organization.js'
import { downloadBatch, downloadRows } from './bulk.js'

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
    const labels = storage.labels?.values || {}
    this.state = {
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
  snapshot = () => this.state
  subscribe = fn => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  set = patch => {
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
    this.set({ until, connected: !!drive?.token, error: warning || '',
      ...(changed && { syncing: false, syncError: '', folderError: '', checkingFolders: false }) })
    if (changed && drive) {
      this.studyPack()
      this.refreshLibrary()
    }
  }
  reconnect = async () => {
    if (this.state.connecting) return false
    this.set({ connecting: true, error: '' })
    try {
      await this.session.reconnect()
      return !!this.drive?.token
    } catch (error) {
      this.set({ error: error.message })
      return false
    } finally { this.set({ connecting: false }) }
  }
  find = id => this.state.books.find(book => book.id === id)
  library() {
    const { books, folders, catalog } = this.state
    const available = catalog ? books : books.filter(book => !book.sample)
    return [...available, ...newLinks(available, folders).map(book => withLabels(book, this.state.labels))]
  }
  pending = () => this.state.labelsDirty || this.dirty().length > 0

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
      if (drive === this.drive) this.set({ catalog })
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
    const next = { ...patchFields(includeSource(book, fileId), { hidden: false }), dirty: true }
    // Commit the PDF and its metadata atomically before advertising it on the shelf.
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
      let count = 0
      const errors = []
      for (const [i, item] of picked.entries()) {
        if (!this.drive?.token) return
        this.set({ busy: 'Drive PDF 가져오는 중… ' + (i + 1) + ' / ' + picked.length })
        try {
          const file = await this.drive.downloadPdf(item.id)
          await this.importFile(file, item.name, item.id)
          count++
        } catch (error) { errors.push(item.name + ' · ' + error.message) }
      }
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

  // Only automatic updates offer downloads. Manual folder registration has
  // its own preview, including the option to keep an index without PDFs.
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

  // Save a verified original without changing the reading position. The
  // same ownership, directory and content checks protect single and batch opens.
  async fetchBook({ fileId, name, hash, parent, bytes }, { signal, direct = false, report } = {}) {
    const drive = parent ? this.drive?.folderReader : this.drive
    if (!drive?.token) throw Object.assign(Error('Drive 읽기 권한을 다시 연결하세요.'), { stopBatch: true })
    const { inspectPdf } = await import('./pdf.js')
    const file = await drive.downloadPdf(fileId, parent, signal, report && ((received, total) =>
      report({ phase: '다운로드 중', received, bytes: total || bytes })))
    signal?.throwIfAborted()
    report?.({ phase: 'PDF 확인 중', received: file.size, bytes: file.size })
    const info = await inspectPdf(file)
    signal?.throwIfAborted()
    if (!drive.token) throw Object.assign(Error('Drive 연결이 만료됐어요.'), { stopBatch: true })
    if (hash && info.id !== hash) throw Error('Drive의 PDF가 변경되었습니다. 폴더를 다시 불러오거나 새 책으로 추가하세요.')
    const known = this.find(info.id)
    const book = withLabels(known ? { ...includeSource(known, fileId), cover: info.cover }
      : { ...info, name, fileId, parent, fields: {}, dirty: direct }, this.state.labels)
    report?.({ phase: '기기에 저장 중', received: file.size, bytes: file.size })
    try { await this.storage.saveBook(book, file) }
    catch { throw Object.assign(Error('PDF를 저장하지 못했어요. 기기 저장 공간을 확인하세요.'), { stopBatch: true }) }
    this.cached.add(book.id)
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

  async open(id, allowFolder = false, targetPage) {
    if (this.state.busy || this.state.loading) return
    this.set({ busy: '책을 여는 중…', error: '', message: '', needPdf: null })
    try {
      if (allowFolder && this.drive) await this.drive.connectFolder()
      const book = this.find(id) || this.library().find(b => b.id === id)
      if (!book) throw Error('도서 목록이 바뀌었습니다. 다시 선택하세요.')
      let file
      if (book.sample) {
        file = this.state.catalog.sampleFile(id)
      } else {
        file = book.linked ? null : await this.storage.getFile(id, { forReading: true })
        if (!file) {
          const parent = this.state.folders.flatMap(f => f.files).find(f => f.fileId === book.fileId)?.parent || book.parent
          if (!this.drive || (parent && !this.drive.folderReader)) return this.set({ needPdf: { ...book, targetPage } })
          const loaded = await this.fetchBook({ ...book, parent, hash: book.linked ? book.hash : book.id })
          id = loaded.id
          file = loaded.file
        }
      }
      const latest = this.find(id)
      const current = targetPage && targetPage <= latest.count ? { page: targetPage, offset: 0 } : locationOf(latest)
      const key = 'board:' + current.page
      this.change(id, { current, ...(valueOf(latest, 'boardEnabled') !== false && !valueOf(latest, key) && { [key]: startingBoard }) })
      this.set({ reader: { id, file } })
    } catch (error) { this.set({ error: error.message }) }
    finally { this.set({ busy: '' }) }
  }

  schedule() {
    if (!this.drive?.token) return
    clearTimeout(this.timer)
    this.timer = setTimeout(this.sync, 1400)
  }

  visitLibrary() {
    this.inLibrary = true
    this.refreshLibrary()
    return () => { this.inLibrary = false }
  }

  refreshLibrary = () => {
    this.checkOnSync = true
    return this.sync()
  }

  // Only a direct click may start an OAuth popup. Silent visits can use
  // existing grants, and keep the previous shelf if any scan fails.
  async checkFolders(connect = false) {
    const { drive } = this
    if (!drive?.token || this.state.checkingFolders || !this.state.folders.length) return
    if (!drive.folderReader && !connect) return
    this.set({ checkingFolders: true, folderError: '' })
    try {
      const reader = connect ? await drive.connectFolder() : drive.folderReader
      const failed = []
      for (const saved of this.state.folders) {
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
    const resume = () => {
      if (document.hidden) return
      if (this.inLibrary && !this.state.busy && !document.querySelector('dialog[open]')) this.refreshLibrary()
      else this.sync()
    }
    const options = { signal: events.signal }
    window.addEventListener('online', resume, options)
    window.addEventListener('focus', resume, options)
    document.addEventListener('visibilitychange', resume, options)
    this.sync()
    const interval = setInterval(() => { if (!document.hidden) this.sync() }, 60000)
    return () => { clearTimeout(this.timer); clearInterval(interval); events.abort() }
  }
}
