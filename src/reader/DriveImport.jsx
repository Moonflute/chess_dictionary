import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookPlus, Check, FileText, FolderOpen, RefreshCw, ShieldCheck } from 'lucide-react'
import { Modal } from './controls'
import { folderId, newLinks, scanFolder } from './folders'

function ReadAccess() {
  return <p className="folder-consent"><ShieldCheck size={18} /><span>
    Google은 <b>Drive 전체 파일 읽기</b> 권한을 요청합니다. 앱은 지정한 폴더에서만 책을 찾으며 원본을 복사하거나 변경하지 않습니다.
  </span></p>
}

export function OpenLinkedPdf({ shelf, book }) {
  const close = () => shelf.set({ needPdf: null })
  return <Modal title="Drive에서 책 열기" close={close}>
    <p>이 기기에서 <b>{book.name}</b> 원본을 받으려면 서재와 같은 Google 계정으로 읽기를 허용하세요.</p>
    <ReadAccess />
    <div className="modal-actions">
      <button className="quiet-btn" onClick={close}>취소</button>
      <button className="forest-btn" onClick={() => shelf.open(book.id, true)}>읽기 허용하고 열기</button>
    </div>
  </Modal>
}

export function DriveImport({ shelf, close, added, settings }) {
  const { config, folders } = shelf.state
  const [link, setLink] = useState('')
  const [nested, setNested] = useState(false)
  const [result, setResult] = useState(null)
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

  const folder = result?.folder
  const total = folder?.files.length || 0
  const fresh = new Set(folder ? newLinks(shelf.library(), [folder]).map(b => b.fileId) : [])
  const known = folder && folders.some(f => f.root === folder.root)
  return <Modal title="Drive에서 추가" className="folder-dialog" close={close}>
    {!folder ? <>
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
    </> : <>
      <div className="folder-title"><FolderOpen size={21} /><b>{folder.name}</b></div>
      <p>{total ? <>PDF {total}개 중 <b>새 책 {fresh.size}권</b> · 중복 {total - fresh.size}개</>
        : '가져올 수 있는 PDF가 없어요. 폴더 위치와 공유 설정을 확인하세요.'}</p>
      {result.excluded > 0 && <p>공유 중이거나 읽을 수 없는 항목 {result.excluded}개를 제외했어요.</p>}
      {total > 0 && <>
        <ul className="folder-preview">{folder.files.map(file => <li key={file.fileId}>
          <FileText size={15} />{file.name}{!fresh.has(file.fileId) && <small>중복</small>}
        </li>)}</ul>
        <p>목록은 다른 기기에서도 볼 수 있어요. PDF는 각 기기에서 책을 처음 열 때 내려받습니다.</p>
      </>}
      <div className="modal-actions">
        <button className="quiet-btn" disabled={!!busy} onClick={() => { setResult(null); report('') }}>
          <ArrowLeft size={17} />이전</button>
        <button className="forest-btn" disabled={!!busy || (!total && !known)} onClick={save}>
          {known ? <Check size={18} /> : <BookPlus size={18} />}{known ? '목록 갱신' : '서재에 추가'}
        </button>
      </div>
    </>}
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}
