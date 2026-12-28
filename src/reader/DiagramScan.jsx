import { useEffect, useRef, useState } from 'react'
import { ScanLine, RotateCcw } from 'lucide-react'
import { paint } from './pdf'
import { Modal } from './controls'
import Setup from './Setup'
import { setupFen } from './study'
import { classifier, decode, grayscale, piecesFrom, refine } from '../learning/recognition'
import weights from '../learning/pieces.bin?url'

function sample(source, width, height, box) {
  const target = document.createElement('canvas')
  target.width = width
  target.height = height
  const ctx = target.getContext('2d')
  if (box) ctx.drawImage(source,box.x,box.y,box.size,box.size,0,0,width,height)
  else ctx.drawImage(source,0,0,width,height)
  return grayscale(ctx.getImageData(0,0,width,height))
}

const clamp = (n, max) => Math.max(0, Math.min(max,n))
export default function DiagramScan({ doc, page, close, apply }) {
  const image = useRef(null)
  const start = useRef(null)
  const [size, setSize] = useState(null)
  const [box, select] = useState(null)
  const [message, report] = useState('체스판을 찾고 있어요…')
  const [reverse, flip] = useState(false)
  const [cells, setCells] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let cancelled = false, task, worker
    const canvas = image.current
    doc.getPage(page).then(async paper => {
      if (cancelled) return
      task = paint(paper, canvas, 1320, 1)
      await task.promise
      if (cancelled) return
      const { width:w, height:h } = canvas
      setSize({ w,h })
      const scale = Math.min(208/Math.min(w,h), 416/Math.max(w,h))
      const width = Math.round(w*scale), height = Math.round(h*scale)
      const gray = sample(canvas,width,height)
      worker = new Worker(new URL('../learning/locate.worker.js', import.meta.url), { type:'module' })
      worker.onmessage = ({ data }) => {
        if (cancelled || start.current) return
        if (data) {
          select(old => old || { x:data.x/scale, y:data.y/scale, size:data.size/scale })
          report('격자가 맞는지 확인하세요. 다른 판은 드래그해서 선택할 수 있어요.')
        } else report('체스판의 왼쪽 위부터 오른쪽 아래까지 드래그하세요.')
      }
      worker.onerror = () => report('체스판 영역을 직접 드래그하세요.')
      worker.postMessage({ gray, width, height }, [gray.buffer])
    }).catch(() => { if (!cancelled) report('페이지를 읽지 못했습니다. 다시 시도하세요.') })
    return () => { cancelled = true; task?.cancel(); worker?.terminate() }
  }, [doc,page])
  function point(e) {
    const r = image.current.getBoundingClientRect()
    return { x: clamp((e.clientX-r.left)*size.w/r.width,size.w), y: clamp((e.clientY-r.top)*size.h/r.height,size.h) }
  }
  function drag(e) {
    const a = start.current
    if (!a) return
    const b = point(e)
    const s = Math.min(Math.max(Math.abs(a.x-b.x),Math.abs(a.y-b.y)),size.w,size.h)
    select({ x: clamp(a.x-(a.x>b.x?s:0),size.w-s), y:clamp(a.y-(a.y>b.y?s:0),size.h-s), size:s })
  }
  async function read() {
    setBusy(true)
    try {
      const response = await fetch(weights)
      if (!response.ok) throw Error()
      const classify = classifier(await response.arrayBuffer())
      const ctx = image.current.getContext('2d')
      const full = grayscale(ctx.getImageData(0,0,size.w,size.h))
      const crop = refine(full,size.w,size.h,box)
      select(crop)
      setCells(decode(sample(image.current,320,320,crop),classify))
    } catch { report('인식 도구를 열지 못했습니다. 연결을 확인하고 다시 시도하세요.') }
    finally { setBusy(false) }
  }
  const result = cells && piecesFrom(cells,reverse)
  return <Modal className="scan-modal" title={cells ? '인식 결과 확인' : page + '쪽 체스판 인식'} close={close}>
    <div hidden={!!cells}>
      <p role="status">{message}</p>
      <div className="scan-image" style={size ? { width:'min(100%, ' + 49*size.w/size.h + 'dvh)' } : {}}
        onPointerDown={e => {
          if (!size || !e.isPrimary) return
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = point(e)
        }} onPointerMove={drag} onPointerUp={e => { drag(e); start.current=null }}
        onPointerCancel={() => { start.current=null }}>
        <canvas ref={image} />
        {box && <div style={{ left:100*box.x/size.w+'%', top:100*box.y/size.h+'%', width:100*box.size/size.w+'%' }} />}
      </div>
      <div className="scan-options">
        <label><input type="checkbox" checked={reverse} onChange={e => flip(e.target.checked)} />흑이 아래쪽</label>
        <button className="forest-btn" disabled={busy || !box || box.size<80} onClick={read}><ScanLine size={17} />기물 인식</button>
      </div>
    </div>
    {result && <>
      <p>차례와 캐슬링 권한을 확인하세요. {result.unsure.length ? '주황색 칸은 인식이 불확실해요.' : '잘못 읽은 기물은 직접 수정하세요.'}</p>
      <Setup fen={setupFen(result.pieces,'w','')} orientation={reverse ? 'black' : 'white'} unsure={result.unsure}
        close={close} apply={fen => apply(fen, reverse ? 'black' : 'white')} />
      <button className="quiet-btn wide" onClick={() => setCells(null)}><RotateCcw size={16} />영역 다시 선택</button>
    </>}
  </Modal>
}
