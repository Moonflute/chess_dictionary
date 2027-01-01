import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Modal } from './controls'
import { BookSelection } from './BookSelection'
import { downloadSize, fileSize } from './bulk'
import { cacheLimit } from './driveCache'

function CacheSettings({ shelf }) {
  const cache = shelf.storage.pdfCache
  const [status, show] = useState(null)
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    let closed = false
    cache.status().then(value => { if (!closed) show(value) })
      .catch(() => report('캐시 정보를 확인하지 못했어요.'))
    return () => { closed = true }
  }, [cache])
  async function reset(enabled) {
    wait(true)
    report('')
    show({ ...status, enabled })
    try {
      await cache.reset(enabled)
      shelf.pdfMemory.clear()
      show({ enabled, bytes: 0 })
    } catch {
      show(status)
      report('캐시를 변경하지 못했어요. 이 기기의 저장 공간을 확인하세요.')
    }
    finally { wait(false) }
  }
  return <section className="drive-cache">
    <label>
      <input type="checkbox" checked={!!status?.enabled} disabled={!status || busy}
        onChange={e => reset(e.target.checked)} />
      이 기기에 캐시 유지
    </label>
    <p>Drive 책을 더 빨리 열 수 있도록 읽은 부분과 마지막 쪽 미리보기를 암호화해 저장해요. 끄면 캐시만 지워져요.</p>
    <p>최대 {cacheLimit / (1024 ** 3)}GB까지 사용하고, 공간이 부족하면 오래된 캐시부터 지워요.</p>
    {status?.enabled && <div>
      <span role="status">캐시 사용량 · {status.bytes ? fileSize(status.bytes) : '0 KB'}</span>
      <button className="quiet-btn" disabled={busy || !status.bytes} onClick={() => reset(true)}>캐시 비우기</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>
}

// Freeze the list so a copy added during a sync is never silently selected.
export default function DeviceCopies({ shelf, single, close }) {
  const [copies] = useState(() => shelf.offlineRows().filter(row => !single || row.id === single))
  const [sizes, setSizes] = useState({})
  const [selected, choose] = useState(() => new Set(single ? [single] : []))
  const [confirm, review] = useState(!!single)
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    // Older downloads don't have a size on the book record. Read only Blob
    // metadata, one book at a time and only while this dialog is open.
    let cancelled = false
    async function measure() {
      const values = {}
      for (const row of copies) {
        if (cancelled) return
        if (!row.bytes) values[row.id] = await shelf.storage.fileSize(row.id).catch(() => 0)
      }
      if (!cancelled) setSizes(values)
    }
    measure()
    return () => { cancelled = true }
  }, [copies, shelf])
  const rows = copies.map(row => ({ ...row, bytes: row.bytes || sizes[row.id] || 0 }))
  const chosen = rows.filter(row => selected.has(row.id))
  const size = downloadSize(confirm || chosen.length ? chosen : rows)
  const back = () => { if (!busy) { if (confirm && !single) review(false); else close() } }
  async function remove() {
    setBusy(true)
    try {
      await shelf.removeCopies(chosen.map(row => row.id))
      close()
    } catch {
      report('저장된 PDF를 삭제하지 못했어요. 잠시 후 다시 시도하세요.')
      setBusy(false)
    }
  }
  return <Modal title={confirm ? '이 기기에서 삭제할까요?' : '이 기기의 저장 관리'} className="selection-dialog" close={back}>
    {!confirm && <CacheSettings shelf={shelf} />}
    {confirm ? <>
      <p><b>{chosen.length === 1 ? chosen[0].title : '선택한 PDF ' + chosen.length + '권'}</b>{size && ' · ' + size}</p>
      <p>이 기기의 PDF와 페이지 미리보기만 삭제해요. <b>Drive 원본, 서재 목록, 진도, 메모와 기보는 유지돼요.</b></p>
      <p>다시 읽으려면 인터넷에 연결되어 있고 Drive 원본에 접근할 수 있어야 해요.</p>
    </> : copies.length > 0 && <>
      <p>오프라인 저장한 책 <b>{copies.length}권</b> 중 삭제할 책을 고르세요. 아직 Drive에 올라가지 않은 PDF는 제외했어요.</p>
      <BookSelection selected={selected} choose={choose} rows={rows.map(row => ({ ...row,
        detail: (row.hidden ? '숨김 · ' : '') + fileSize(row.bytes),
      }))} />
      {size && <p className="batch-size">{chosen.length ? '선택한 PDF' : '전체 PDF'} · {size}</p>}
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="modal-actions">
      <button className="quiet-btn" disabled={busy} onClick={back}>{confirm ? '취소' : '완료'}</button>
      {copies.length > 0 && <button className="forest-btn remove-copies" disabled={!chosen.length || busy}
        onClick={confirm ? remove : () => review(true)}>
        <Trash2 size={16} />{busy ? '삭제 중…' : confirm ? '이 기기에서 삭제' : chosen.length + '권 삭제'}
      </button>}
    </div>
  </Modal>
}
