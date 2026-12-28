import { useEffect, useRef, useState } from 'react'
import { ScanLine, RotateCcw, ScanEye } from 'lucide-react'
import { paint } from './pdf'
import { Modal } from './controls'
import Setup from './Setup'
import { setupFen } from './study'
import { classifier, scanCandidates, grayscale, piecesFrom, refine } from '../learning/recognition'
import weights from '../learning/pieces.bin?url'

function sample(source, width, height, box) {
  const target = document.createElement('canvas')
  target.width = width
  target.height = height
  const ctx = target.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  if (box) ctx.drawImage(source,box.x,box.y,box.size,box.size,0,0,width,height)
  else ctx.drawImage(source,0,0,width,height)
  return grayscale(ctx.getImageData(0,0,width,height))
}

const clamp = (n, max) => Math.max(0, Math.min(max,n))

function Reference({ source, box }) {
  const canvas = useRef(null)
  useEffect(() => {
    const ctx = canvas.current.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source.current,box.x,box.y,box.size,box.size,0,0,640,640)
  }, [source, box])
  return <div className="scan-reference">
    <strong>PDF 원본</strong>
    <canvas ref={canvas} width="640" height="640" aria-label="선택한 체스판 원본" />
  </div>
}

function Results({ options, source, box, reverse, close, apply, retry }) {
  const [index, choose] = useState(0)
  const [compare, toggle] = useState(false)
  const orientation = reverse ? 'black' : 'white'
  const choices = options.length ? options : [{ cells: [] }]
  const result = choices[index]
  return <>
    <div className="scan-choices">
      {options.map((_,i) => <button key={i} aria-pressed={index === i} onClick={() => {
        choose(i)
        if (matchMedia('(max-width: 759px)').matches) toggle(false)
      }}>
        후보 {i+1}
      </button>)}
      <button aria-pressed={compare} onClick={() => toggle(!compare)}>
        <ScanEye size={16} />{compare ? '배치 보기' : '원본 보기'}
      </button>
    </div>
    <p role="status">{!options.length ? '기물 수를 올바르게 읽지 못했어요. 원본을 보고 직접 배치하거나 영역을 다시 선택하세요.'
      : result.invalid ? '기물 수나 폰 위치가 맞지 않아요. 다른 후보를 고르거나 원본과 비교해 수정하세요.'
      : result.cells.some(c => c.score < .85) ? '주황색 칸은 판독이 불확실해요. 원본과 비교하고 둘 차례를 선택하세요.'
      : '원본과 배치를 비교한 뒤 둘 차례와 캐슬링 권한을 확인하세요.'}</p>
    <div className={'scan-results' + (compare ? ' comparing' : '')}>
      {compare && <Reference source={source} box={box} />}
      {/* Switching candidates or viewing the original must not discard corrections. */}
      {choices.map(({ cells },i) => {
        const { pieces, unsure } = piecesFrom(cells, reverse)
        return <div className="scan-draft" key={i} hidden={i !== index}>
          <Setup fen={setupFen(pieces,'w','')} orientation={orientation} unsure={unsure}
            close={close} apply={fen => apply(fen,orientation)} />
        </div>
      })}
    </div>
    <button className="quiet-btn wide" onClick={retry}><RotateCcw size={16} />영역 다시 선택</button>
  </>
}

export default function DiagramScan({ doc, page, close, apply }) {
  const image = useRef(null)
  const start = useRef(null)
  const detector = useRef(null)
  const [size, setSize] = useState(null)
  const [box, select] = useState(null)
  const [message, report] = useState('체스판을 찾고 있어요…')
  const [reverse, flip] = useState(false)
  const [options, setOptions] = useState(null)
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
      detector.current = worker
      worker.onmessage = ({ data }) => {
        if (Array.isArray(data)) {
          setOptions(data)
          setBusy(false)
          return
        }
        if (cancelled || start.current) return
        if (data) {
          select(old => old || { x:data.x/scale, y:data.y/scale, size:data.size/scale })
          report('격자가 맞는지 확인하세요. 다른 판은 드래그해서 선택할 수 있어요.')
        } else report('체스판의 왼쪽 위부터 오른쪽 아래까지 드래그하세요.')
      }
      worker.onerror = () => {
        detector.current = null
        setBusy(false)
        report('영역을 직접 드래그해서 기물 인식을 다시 눌러 주세요.')
      }
      worker.postMessage({ gray, width, height }, [gray.buffer])
    }).catch(() => { if (!cancelled) report('페이지를 읽지 못했습니다. 다시 시도하세요.') })
    return () => { cancelled = true; detector.current = null; task?.cancel(); worker?.terminate() }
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
      const model = await response.arrayBuffer()
      if (!image.current) return
      const ctx = image.current.getContext('2d')
      const full = grayscale(ctx.getImageData(0,0,size.w,size.h))
      const crop = refine(full,size.w,size.h,box)
      select(crop)
      const gray = sample(image.current,320,320,crop)
      if (detector.current) detector.current.postMessage({ gray, weights:model }, [gray.buffer,model])
      else {
        setOptions(scanCandidates(gray,classifier(model)))
        setBusy(false)
      }
    } catch {
      setBusy(false)
      report('인식 도구를 열지 못했습니다. 연결을 확인하고 다시 시도하세요.')
    }
  }
  return <Modal className="scan-modal" title={options ? '인식 결과 확인' : page + '쪽 체스판 인식'} close={close}>
    <div hidden={!!options}>
      <p role="status">{message}</p>
      <div className="scan-image" style={size ? { width:'min(100%, ' + 49*size.w/size.h + 'dvh)' } : {}}
        onPointerDown={e => {
          if (!size || !e.isPrimary || busy) return
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = point(e)
        }} onPointerMove={drag} onPointerUp={e => { drag(e); start.current=null }}
        onPointerCancel={() => { start.current=null }}>
        <canvas ref={image} />
        {box && <div style={{ left:100*box.x/size.w+'%', top:100*box.y/size.h+'%', width:100*box.size/size.w+'%' }} />}
      </div>
      <div className="scan-options">
        <label><input type="checkbox" checked={reverse} onChange={e => flip(e.target.checked)} />흑이 아래쪽</label>
        <button className="forest-btn" disabled={busy || !box || box.size<80} onClick={read}><ScanLine size={17} />{busy ? '판독 중…' : '기물 인식'}</button>
      </div>
    </div>
    {options && <Results options={options} source={image} box={box} reverse={reverse} close={close}
      apply={apply} retry={() => setOptions(null)} />}
  </Modal>
}
