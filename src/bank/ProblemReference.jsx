import { useCallback, useEffect, useState } from 'react'
import { Maximize2, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react'
import { Modal } from '../reader/controls'

function Enlarged({ title, image, close }) {
  const [zoom,setZoom] = useState(false)
  return <Modal title={title} className="bank-enlarged" close={close}>
    <div className="bank-image-scroll">
      <img src={image} alt={title} className={zoom ? 'zoomed' : ''} />
    </div>
    <button className="quiet-btn" onClick={() => setZoom(!zoom)}>
      {zoom ? <><ZoomOut size={17} />화면에 맞추기</> : <><ZoomIn size={17} />더 크게 보기</>}
    </button>
  </Modal>
}

function Unavailable({ shelf, bookId, retry }) {
  const [busy,wait] = useState(false)
  const [error,report] = useState('')
  const book = shelf.find(bookId)
  const connect = book?.fileId && !shelf.drive?.token
  const folder = book?.fileId && !connect && shelf.parentOf(book) && !shelf.drive.folderReader
  useEffect(() => {
    window.addEventListener('online',retry)
    return () => window.removeEventListener('online',retry)
  },[retry])
  async function tryAgain() {
    wait(true)
    try {
      if (connect && !await shelf.reconnect()) throw Error('Drive 연결을 확인해 주세요.')
      if (folder) await shelf.drive.connectFolder()
      retry()
    } catch (e) { report(e.message) }
    finally { wait(false) }
  }
  return <div className="bank-reference-status" role="status">
    <strong>PDF 원본을 불러오지 못했어요.</strong>
    <span>{error || (!book ? '서재에 같은 PDF를 다시 추가해 주세요.' :
      folder ? '폴더의 원본을 보려면 Google Drive 전체 파일 읽기 권한이 필요해요.' :
        '원본 없이도 기물을 수정하고 저장할 수 있어요.')}</span>
    <button className="quiet-btn" disabled={busy || shelf.state.connecting} onClick={tryAgain}>
      <RefreshCw size={15} />{busy ? '연결 중…' : connect ? 'Drive 다시 연결' : folder ? '읽기 허용' : '다시 시도'}
    </button>
  </div>
}

export default function ProblemReference({ shelf, row }) {
  const { bookId,page,slot,box } = row
  const [preview,show] = useState()
  const [attempt,setAttempt] = useState(0)
  const [open,enlarge] = useState(false)
  const retry = useCallback(() => {
    show(undefined)
    setAttempt(n=>n+1)
  },[])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => { controller.abort(); show(null) },30000)
    let url
    async function render() {
      try {
        const { problemPreview } = await import('./convert.js')
        const result = await problemPreview(shelf,{ bookId,page,slot,box },signal)
        if (signal.aborted) return
        if (!result) return show(null)
        url = URL.createObjectURL(result.blob)
        show({ url,whole:result.whole })
      } catch { if (!signal.aborted) show(null) }
      finally { clearTimeout(timer) }
    }
    render()
    return () => {
      clearTimeout(timer)
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  },[shelf,bookId,page,slot,box,attempt])
  const label = preview?.whole ? '원본 페이지' : 'PDF 원본'
  const title = label+' · '+page+'쪽'
  return <aside className="bank-reference" aria-label="문제 원본">
    {preview === undefined ? <div className="bank-reference-status" role="status">PDF {page}쪽 불러오는 중…</div> :
      !preview ? <Unavailable shelf={shelf} bookId={bookId} retry={retry} /> :
        <button className="bank-thumbnail" aria-label={title+' 확대'} onClick={() => enlarge(true)}>
          <strong>{label} <span>{page}쪽</span></strong>
          <img src={preview.url} alt={preview.whole ? '문제가 실린 전체 페이지' : '책에 인쇄된 문제 체스판'} />
          <span><Maximize2 size={16} />확대</span>
        </button>}
    {open && preview && <Enlarged title={title} image={preview.url} close={() => enlarge(false)} />}
  </aside>
}
