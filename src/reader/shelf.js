import { clientId } from '../access/owner.js'
import { installCatalog, loadCatalog } from '../access/catalogAccess.js'
import { pickPdf } from './drive.js'
import { discoverBooks, newLinks, readFolders, saveFolder } from './folders.js'
import { synchronize } from './sync.js'
import { samples } from './samples.js'
import { locationOf, pageChange, patchFields, startingBoard, valueOf } from './study.js'

export class Shelf {
  constructor({ drive, user, storage }) {
    this.drive = drive
    this.storage = storage
    this.device = storage.device
    this.state = {
      catalog: null, catalogBusy: '', catalogError: '',
      books: [...storage.books, ...samples.filter(s => !storage.books.some(b => b.id === s.id))],
      folders: [], checkingFolders: false, folderError: '',
      config: { clientId, apiKey: storage.apiKey || '' },
      account: user.displayName || 'Google Drive', message: '', error: '', busy: '', syncing: false,
    }
  }

  listeners = new Set()
  snapshot = () => this.state
  subscribe = fn => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  set = patch => {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach(fn => fn())
  }
  find = id => this.state.books.find(book => book.id === id)
  library() {
    const { books, folders, catalog } = this.state
    const available = catalog ? books : books.filter(book => !book.sample)
    return [...available, ...newLinks(available, folders)]
  }

  // A missing or damaged optional opening pack must never block personal PDFs.
  async studyPack(file) {
    if (this.state.catalogBusy || this.state.catalog) return
    this.set({ catalogBusy: file ? '학습 자료를 등록하고 있어요…' : '저장한 학습 자료를 확인하고 있어요…', catalogError: '' })
    try {
      const catalog = file ? await installCatalog(this.drive, file) : await loadCatalog(this.drive)
      if (this.drive.token) this.set({ catalog })
    } catch (error) {
      this.set({ catalogError: error.message })
    } finally { this.set({ catalogBusy: '' }) }
  }
  dirty = () => this.state.books.filter(b => b.dirty).map(b => b.id)
  file = id => this.storage.getFile(id)

  replace(book) {
    const books = this.state.books
    this.set({ books: this.find(book.id) ? books.map(b => b.id === book.id ? book : b) : [book, ...books] })
  }

  persist = async (book, file) => {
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
    const next = { ...patchFields(book, { hidden: false }), fileId: book.fileId || fileId, dirty: true }
    // Commit the PDF and its metadata atomically before advertising it on the shelf.
    try { await this.storage.saveBook(next, file) }
    catch { throw Error('PDF를 기기에 저장할 수 없습니다. 브라우저 저장 공간을 확인하세요.') }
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
        if (!this.drive.token) return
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

  async open(id, allowFolder = false, targetPage) {
    if (this.state.busy || this.state.loading) return
    this.set({ busy: '책을 여는 중…', error: '', message: '', needPdf: null })
    try {
      if (allowFolder) await this.drive.connectFolder()
      const book = this.find(id) || this.library().find(b => b.id === id)
      if (!book) throw Error('도서 목록이 바뀌었습니다. 다시 선택하세요.')
      let file
      if (book.sample) {
        file = this.state.catalog.sampleFile(id)
      } else {
        file = book.linked ? null : await this.file(id)
        if (!file) {
          const source = book.linked ? book : this.state.folders.flatMap(f => f.files).find(f => f.fileId === book.fileId)
          const drive = source ? this.drive.folderReader : this.drive
          if (!drive) return this.set({ needPdf: { ...book, targetPage } })
          const { inspectPdf } = await import('./pdf.js')
          file = await drive.downloadPdf(book.fileId, source?.parent)
          const info = await inspectPdf(file)
          const expected = book.linked ? book.hash : id
          if (expected && info.id !== expected) throw Error('Drive의 PDF가 변경되었습니다. 폴더를 다시 불러오거나 새 책으로 추가하세요.')
          id = info.id
          const known = this.find(id)
          await this.persist(known ? { ...known, cover: info.cover }
            : { ...info, name: book.name, fileId: book.fileId, fields: {} }, file)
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
    if (this.state.checkingFolders || !this.state.folders.length) return
    if (!drive.folderReader && !connect) return
    this.set({ checkingFolders: true, folderError: '' })
    try {
      const reader = connect ? await drive.connectFolder() : drive.folderReader
      let added = 0
      const failed = []
      for (const saved of this.state.folders) {
        if (!drive.token || !reader.token) break
        try {
          const updated = await discoverBooks(drive, reader, saved)
          if (updated === saved || !drive.token || !this.state.folders.includes(saved)) continue
          added += newLinks(this.library(), [updated]).length
          this.set({ folders: this.state.folders.map(f => f === saved ? updated : f) })
        } catch { failed.push(saved.name) }
      }
      if (added) this.set({ message: 'Drive에서 새 책 ' + added + '권을 서재에 추가했습니다.' })
      if (failed.length) this.set({ folderError: failed.join(', ') + ' 폴더를 확인하지 못했어요. 기존 목록은 유지됩니다.' })
    } catch (error) {
      this.set({ folderError: error.message })
    } finally { this.set({ checkingFolders: false }) }
  }

  sync = async () => {
    const drive = this.drive
    if (!drive || this.state.syncing || !navigator.onLine) return
    this.set({ syncing: true, syncError: '' })
    try {
      const folder = await synchronize(drive, this.device, this)
      if (this.drive !== drive) return
      const current = this.state.folders
      const folders = await readFolders(drive, current)
      if (current === this.state.folders) this.set({ folders })
      this.set({ folder, synced: Date.now() })
      if (this.checkOnSync) {
        this.checkOnSync = false
        void this.checkFolders()
      }
      if (this.dirty().length) this.schedule()
    } catch (error) {
      if (this.drive !== drive) return
      this.set({ syncError: error.message })
    } finally {
      if (this.drive === drive) this.set({ syncing: false })
    }
  }

  monitor() {
    const events = new AbortController()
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
