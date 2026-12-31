import { useEffect, useRef, useState } from 'react'
import { Download, FileText, FolderOpen, RefreshCw, ShieldCheck } from 'lucide-react'
import { Modal } from './controls'
import { folderId, scanFolder } from './folders'
import BulkImport from './BulkImport'
import { titleOf } from './study'

function ReadAccess() {
  return <p className="folder-consent"><ShieldCheck size={18} /><span>
    Google은 <b>Drive 전체 파일 읽기</b> 권한을 요청합니다. 앱은 지정한 폴더에서만 책을 찾으며 원본을 복사하거나 변경하지 않습니다.
  </span></p>
}

export function OpenLinkedPdf({ shelf, book }) {
  const close = () => shelf.set({ needPdf: null })
  const { connected, connecting, error } = shelf.state
  if (!connected) return <Modal title="Drive에서 책 열기" close={close}>
    <p><b>{titleOf(book)}</b> 책을 온라인으로 읽으려면 Drive를 다시 연결하세요.</p>
    <div className="modal-actions">
      <button className="quiet-btn" disabled={connecting} onClick={close}>취소</button>
      <button className="forest-btn" disabled={connecting} onClick={async () => {
        if (await shelf.reconnect()) shelf.open(book.id, false, book.targetPage)
      }}>{connecting ? '연결 중…' : 'Drive 연결하고 열기'}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </Modal>
  return <Modal title="Drive에서 책 열기" close={close}>
    <p><b>{titleOf(book)}</b> 책을 온라인으로 읽으려면 서재와 같은 Google 계정으로 읽기를 허용하세요.</p>
    <ReadAccess />
    <div className="modal-actions">
      <button className="quiet-btn" onClick={close}>취소</button>
      <button className="forest-btn" onClick={() => shelf.open(book.id, true, book.targetPage)}>읽기 허용하고 열기</button>
    </div>
  </Modal>
}

export function DriveImport({ shelf, close, added, settings }) {
  const { config, connected, connecting } = shelf.state
  const folders = shelf.state.folders.filter(folder => !folder.picked)
  const [link, setLink] = useState('')
  const [nested, setNested] = useState(false)
  const [result, setResult] = useState(null)
  const [bulk, showBulk] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, report] = useState('')
  const scan = useRef()
  useEffect(() => () => scan.current?.abort(), [])

  async function preview(value, includeChildren) {
    report('')
    const controller = new AbortController()
    scan.current = controller
    try {
      const root = folderId(value)
      setBusy('폴더 목록을 확인하고 있어요…')
      const reader = await shelf.drive.connectFolder()
      setResult(await scanFolder(reader, root, includeChildren, controller.signal))
    } catch (error) {
      if (!controller.signal.aborted) report(error.message)
    } finally { setBusy('') }
  }

  async function save() {
    setBusy('서재에 추가하고 있어요…')
    report('')
    try {
      await shelf.importFolder(result.folder)
      added()
    } catch (error) { report(error.message) }
    finally { setBusy('') }
  }

  if (bulk || result) return <BulkImport shelf={shelf} result={result} busy={busy} error={error} close={close}
    save={save} back={() => { setResult(null); showBulk(false); report('') }} />
  const rows = shelf.downloadRows()
  const batch = rows.length > 0 && <button className="bulk-entry" disabled={!!busy} aria-label="오프라인 저장"
    onClick={() => { report(''); showBulk(true) }}>
    <Download size={20} /><span>오프라인 저장<small>전체 또는 선택한 책을 이 기기에 저장</small></span>
    <b>{rows.filter(row => !row.cached).length}권 가능</b>
  </button>
  if (!connected) return <Modal title="Drive에서 추가" close={close}>
    {batch}
    <p>폴더를 불러오거나 PDF를 선택하려면 Drive를 다시 연결하세요.</p>
    <button className="forest-btn wide" disabled={connecting} onClick={shelf.reconnect}>
      {connecting ? '연결 중…' : 'Drive 다시 연결'}
    </button>
    {shelf.state.error && <p role="alert">{shelf.state.error}</p>}
  </Modal>
  return <Modal title="Drive에서 추가" className="folder-dialog" close={close}>
    {batch}
    <p>Google Drive에서 책을 모아 둔 폴더의 링크를 복사하세요. 공유 설정은 <b>제한됨</b>으로 두세요.</p>
    <form onSubmit={event => { event.preventDefault(); if (!busy) preview(link, nested) }}>
      <label>Drive 폴더 링크<input type="text" value={link} autoComplete="off" autoCapitalize="none"
        spellCheck={false} disabled={!!busy} placeholder="https://drive.google.com/drive/folders/…"
        onChange={e => { setLink(e.target.value); report('') }} /></label>
      <label className="folder-nested"><input type="checkbox" disabled={!!busy}
        checked={nested} onChange={e => setNested(e.target.checked)} />하위 폴더 포함</label>
      <ReadAccess />
      <button type="submit" className="forest-btn wide" disabled={!!busy || !link.trim()}>
        <FolderOpen size={18} />폴더 확인
      </button>
    </form>
    {folders.length > 0 && <div className="saved-folders">
      <h3>폴더 다시 불러오기</h3>
      {folders.map(f => <button key={f.indexId} disabled={!!busy} onClick={() => {
        const url = 'https://drive.google.com/drive/folders/' + f.root
        setLink(url)
        setNested(f.nested)
        preview(url, f.nested)
      }}><RefreshCw size={15} /><span>{f.name}</span><small>PDF {f.files.length}개</small></button>)}
    </div>}
    <button className="quiet-btn wide" disabled={!!busy} onClick={() => {
      if (!config.apiKey) { close(); settings(); return }
      added()
      shelf.pick()
    }}><FileText size={16} />{config.apiKey ? 'PDF 직접 선택' : '선택한 파일만 허용하는 Picker 설정'}</button>
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}
