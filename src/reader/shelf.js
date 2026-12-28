import { clientId } from '../access/owner.js'
import { pickPdf } from './drive.js'
import { synchronize } from './sync.js'
import { samples } from './samples.js'
import { locationOf, pageChange, patchFields, startingBoard, valueOf } from './study.js'

export class Shelf {
  constructor({ drive, user, storage, catalog }) {
    this.drive = drive
    this.storage = storage
    this.device = storage.device
    this.catalog = catalog
    this.state = {
      books: [...storage.books, ...samples.filter(s => !storage.books.some(b => b.id === s.id))],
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
    this.set({ busy: 'Drive에서 PDF 선택 중…', error: '' })
    try {
      const picked = await pickPdf(this.drive, this.state.config)
      if (!picked) return
      this.set({ busy: 'Drive에서 PDF 가져오는 중…' })
      const file = await this.drive.downloadPdf(picked.id)
      await this.importFile(file, picked.name, picked.id)
    } catch (error) {
      this.set({ error: error.message })
    } finally { this.set({ busy: '' }) }
  }

  async open(id) {
    if (this.state.busy || this.state.loading) return
    this.set({ busy: '책을 여는 중…', error: '', message: '' })
    try {
      const book = this.find(id)
      let file
      if (book.sample) {
        file = this.catalog.sampleFile(id)
      } else {
        file = await this.file(id)
        if (!file) {
          file = await this.drive.downloadPdf(book.fileId)
          const { inspectPdf } = await import('./pdf.js')
          const info = await inspectPdf(file)
          if (info.id !== id) throw Error('Drive의 PDF가 변경되었습니다. 새 책으로 추가하세요.')
          await this.persist({ ...this.find(id), cover: info.cover }, file)
        }
      }
      const latest = this.find(id)
      const current = locationOf(latest)
      const key = 'board:' + current.page
      this.change(id, { current, ...(!valueOf(latest, key) && { [key]: startingBoard }) })
      this.set({ reader: { id, file } })
    } catch (error) { this.set({ error: error.message }) }
    finally { this.set({ busy: '' }) }
  }

  schedule() {
    if (!this.drive) return
    clearTimeout(this.timer)
    this.timer = setTimeout(this.sync, 1400)
  }

  sync = async () => {
    const drive = this.drive
    if (!drive || this.state.syncing || !navigator.onLine) return
    this.set({ syncing: true, syncError: '' })
    try {
      const folder = await synchronize(drive, this.device, this)
      if (this.drive !== drive) return
      this.set({ folder, synced: Date.now() })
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
    for (const name of ['online', 'focus', 'visibilitychange']) {
      window.addEventListener(name, this.sync, { signal: events.signal })
    }
    this.sync()
    const interval = setInterval(() => { if (!document.hidden) this.sync() }, 60000)
    return () => { clearTimeout(this.timer); clearInterval(interval); events.abort() }
  }
}
