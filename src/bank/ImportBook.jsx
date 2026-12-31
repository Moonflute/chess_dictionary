import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Puzzle } from 'lucide-react'
import { Modal } from '../reader/controls'
import { titleOf } from '../reader/study'
import { register } from './store'

export default function ImportBook({ shelf, book, close, showBank }) {
  const job = useRef(null)
  const [progress, setProgress] = useState(null)
  const [result, finish] = useState(null)
  const [error, fail] = useState('')
  const existing = shelf.state.workbooks.fields[book.hash || book.id]?.value.rows.length
  const offline = shelf.cached.has(book.id)
  const [stopping, stop] = useState(false)
  useEffect(() => () => job.current?.abort(), [])
  function cancel() {
    if (!job.current) return close()
    stop(true)
    job.current.abort()
  }
  async function run() {
    const controller = new AbortController()
    job.current = controller
    const { signal } = controller
    const report = (label, value, max) => setProgress({ label,value,max })
    fail('')
    report('PDF 여는 중')
    let file
    try {
      let current = book
      if (offline) file = await shelf.storage.getFile(book.id, { forReading:true })
      else {
        if (!shelf.drive?.token && !await shelf.reconnect()) throw Error('Drive 연결을 확인해 주세요.')
        signal.throwIfAborted()
        const parent = shelf.parentOf(book)
        if (parent) await shelf.drive.connectFolder()
        signal.throwIfAborted()
        const loaded = await shelf.onlineBook({ ...book, parent, hash:book.linked ? book.hash : book.id },signal)
        current = loaded.book
        file = loaded.file
      }
      if (!file) throw Error('PDF를 찾지 못했어요. 서재를 새로고침해 주세요.')
      signal.throwIfAborted()
      const { convert } = await import('./convert.js')
      const rows = await convert(file,current,signal,report)
      signal.throwIfAborted()
      report('문제은행에 저장 중')
      job.current = null
      // A folder-only link may not have a reading record yet. Persist its
      // source metadata so the original page opens on other devices too.
      if (book.linked) await shelf.persist({ ...shelf.find(current.id),dirty:true })
      const saved = await register(shelf,shelf.find(current.id),rows)
      finish({ ...saved,id:current.id })
    } catch (e) {
      if (!signal.aborted) fail(e.message || '변환에 실패했어요. 다시 시도해 주세요.')
    } finally {
      file?.prepared?.destroy()?.catch(() => {})
      job.current = null
      stop(false)
      setProgress(null)
    }
  }
  return <Modal title="문제집으로 변환" close={() => { if (!progress) close() }}>
    <p><strong>{titleOf(book)}</strong></p>
    {result ? <>
      <p role="status">총 {result.total.toLocaleString()}문제 · 새로 등록 {result.added.toLocaleString()}개</p>
      <p>자동 채점 {result.automatic.toLocaleString()}개 · 직접 채점 {result.manual.toLocaleString()}개 · 검토 필요 {result.review.toLocaleString()}개</p>
      {!!result.manual && <p>스캔한 해답을 자동으로 읽기 어려운 문제는 직접 두고 원문과 비교할 수 있어요.</p>}
      {!!result.review && <p>‘검토 필요’에서 기물 배치와 해답을 확인하고 저장하세요.</p>}
      <button className="forest-btn wide" onClick={() => showBank(result.total ? result.id : '')}>이 책의 문제 보기<ArrowRight size={17} /></button>
    </> : progress ? <>
      <p role="status">{stopping ? '변환을 중지하는 중…' : progress.label}
        {!!progress.max && ' · ' + progress.value + ' / ' + progress.max}</p>
      <progress style={{width:'100%'}} max={progress.max} value={progress.value} />
      <p>변환하는 동안 이 화면을 열어 두세요. 중지하면 기존 문제는 그대로 남아요.</p>
      <button className="quiet-btn wide" disabled={stopping || progress.label === '문제은행에 저장 중'} onClick={cancel}>변환 중지</button>
    </> : <>
      <p>책 전체에서 체스판과 해답을 찾아 한 판씩 등록해요. 스캔본은 시간이 걸리고 직접 확인할 문제가 생길 수 있어요.</p>
      <p>원본과 읽던 위치는 유지돼요. 문제와 풀이 기록은 이 기기와 내 Drive의 비공개 앱 데이터에 저장돼요.</p>
      {!!existing && <p>이미 {existing.toLocaleString()}문제를 변환했어요. 다시 변환해도 수정한 내용과 풀이 기록은 유지돼요.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        {existing ? <button className="quiet-btn" onClick={() => showBank(book.hash || book.id)}>문제 보기</button>
          : <button className="quiet-btn" onClick={close}>취소</button>}
        <button className="forest-btn" onClick={run}><Puzzle size={17} />{existing ? '다시 변환' : '변환 시작'}</button>
      </div>
    </>}
  </Modal>
}
