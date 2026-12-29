import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookPlus, Check, Download, FolderOpen } from 'lucide-react'
import { Modal } from './controls'
import { BookSelection } from './BookSelection'
import { newLinks } from './folders'
import { downloadSize, fileSize } from './bulk'

export default function BulkImport({ shelf, result, back, close, save, busy, error, downloadIds, discovered }) {
  // Freeze the proposed selection on open. New discoveries during a sync
  // must not silently expand a download the owner already reviewed.
  const [selected, choose] = useState(() => new Set(downloadIds))
  const [progress, update] = useState(null)
  const [summary, finish] = useState(null)
  const [problem, report] = useState('')
  const controller = useRef()
  useEffect(() => () => controller.current?.abort(), [])
  const folder = result?.folder
  const { folders, connected, connecting } = shelf.state
  const allRows = shelf.downloadRows(folder)
  const rows = downloadIds ? allRows.filter(row => !row.cached && downloadIds.has(row.fileId)) : allRows
  const pending = rows.filter(row => !row.cached)
  const selection = pending.filter(row => selected.has(row.fileId))
  const known = folder && folders.some(f => f.root === folder.root)
  const fresh = folder && newLinks(shelf.library(), [folder]).length
  const size = downloadSize(selection)
  const needsReader = selection.some(row => row.parent) && !shelf.drive?.folderReader

  async function download() {
    if (controller.current || !selection.length) return
    const task = new AbortController()
    controller.current = task
    finish(null)
    report('')
    update({ name: 'Drive 연결 확인 중…', index: 0, total: selection.length })
    try {
      const status = await shelf.downloadMany(selection, !!folder, task.signal, update)
      const remaining = new Set(shelf.downloadRows(folder).filter(row => !row.cached).map(row => row.fileId))
      choose(new Set(selection.filter(row => remaining.has(row.fileId)).map(row => row.fileId)))
      finish(status)
    } catch (err) {
      report(task.signal.aborted ? '불러오기를 중단했어요.' : err.message)
    } finally {
      controller.current = null
      update(null)
    }
  }

  const stop = () => controller.current?.abort()
  const title = discovered ? 'Drive에서 찾은 새 책' : downloadIds ? 'PDF 일괄 다운로드'
    : folder ? 'Drive에서 추가' : 'PDF 일괄 불러오기'
  return <Modal title={title} className="selection-dialog" close={progress ? stop : close}>
    {folder && <div className="folder-title"><FolderOpen size={21} /><b>{folder.name}</b></div>}
    {progress ? <div className="batch-progress" role="status">
      <p><b>{progress.index} / {progress.total}권</b> · {progress.phase || '연결 중'}</p>
      <progress aria-label="현재 책 다운로드" value={progress.bytes ? progress.received || 0 : undefined} max={progress.bytes || 1} />
      <p>{progress.name}</p>
      {progress.received > 0 && <p>{fileSize(progress.received)}{progress.bytes > 0 && ' / ' + fileSize(progress.bytes)}</p>}
      <p>완료된 책은 중단해도 남아요. 이 화면을 열어 두세요.</p>
      <button className="quiet-btn wide" onClick={stop}>불러오기 중단</button>
    </div> : <>
      {discovered ? !summary && <p>연결한 폴더에서 <b>새 책 {pending.length}권</b>을 찾았어요. 지금 이 기기에 내려받을 책을 확인하세요.</p>
        : downloadIds ? pending.length > 0 && <p>이 기기에 없는 PDF만 모았어요. 받지 않을 책은 체크를 해제하세요.</p> : folder ? <>
        <p>PDF {folder.files.length}개 중 <b>새 책 {fresh}권</b> · 중복 {folder.files.length - fresh}개</p>
        {result.excluded > 0 && <p>공유 중이거나 읽을 수 없는 항목 {result.excluded}개를 제외했어요.</p>}
      </> : <p>전체 {rows.length}권 중 <b>{rows.length - pending.length}권 저장됨</b> · 이미 받은 책은 건너뛰어요.</p>}
      {summary && <div className="batch-result" role="status">
        <b>{summary.stopped ? '중단' : '처리 결과'} · {summary.done}권 저장 완료</b>
        {!!summary.failures.length && <details open><summary>실패 {summary.failures.length}권</summary>
          {summary.failures.map(({ row, message }) => <p key={row.fileId}>{row.title} · {message}</p>)}</details>}
        {summary.remaining > 0 && <p>시작하지 않은 책 {summary.remaining}권</p>}
      </div>}
      {rows.length > 0 && <BookSelection selected={new Set(selection.map(row => row.fileId))} choose={choose} rows={rows.map(row => ({
        id: row.fileId, title: row.title, original: row.name, disabled: row.cached,
        detail: row.cached ? '저장됨' : fileSize(row.bytes),
      }))} />}
      {folder && <p>{selection.length
        ? '선택한 책만 서재에 저장해요. 폴더 자동 추가 설정은 바뀌지 않아요.'
        : '선택 없이 ' + (known ? '목록을 갱신하면' : '서재에 추가하면') + ' 폴더 전체 목록과 새 책을 자동으로 불러와요. 원본은 처음 열 때 받아요.'}</p>}
      {needsReader && connected && <p>받으려면 같은 계정으로 Drive 읽기를 허용하세요.</p>}
      {size && <p className="batch-size">선택한 원본 용량 · {size}</p>}
      {discovered && !summary && <p>건너뛴 책은 서재에 남아요. 나중에 ‘일괄 다운로드’로 받을 수 있어요.</p>}
      {(problem || error || (!connected && shelf.state.error)) && <p role="alert">{problem || error || shelf.state.error}</p>}
      {busy && <p role="status">{busy}</p>}
      <div className="modal-actions">
        {back ? <button className="quiet-btn" disabled={!!busy || connecting} onClick={back}><ArrowLeft size={16} />이전</button>
          : discovered && !summary ? <button className="quiet-btn" onClick={close}>나중에</button>
            : selection.length > 0 && <button className="quiet-btn" onClick={close}>취소</button>}
        {!connected ? <button className="forest-btn" disabled={connecting} onClick={shelf.reconnect}>
          {connecting ? '연결 중…' : 'Drive 다시 연결'}
        </button> : selection.length ? <button className="forest-btn" onClick={download} disabled={!!busy}>
          <Download size={17} />{selection.length === pending.length ? '전체' : '선택'} {selection.length}권 {downloadIds ? '다운로드' : '불러오기'}
        </button> : folder && !summary ? <button className="forest-btn" disabled={!!busy} onClick={save}>
          {known ? <Check size={18} /> : <BookPlus size={18} />}{known ? '목록 갱신' : '서재에 추가'}
        </button> : (!pending.length || summary) ? <button className="forest-btn" onClick={close}>완료</button>
          : <button className="forest-btn" disabled>{downloadIds ? '책을 선택하세요' : '선택한 책 불러오기'}</button>}
      </div>
    </>}
  </Modal>
}
