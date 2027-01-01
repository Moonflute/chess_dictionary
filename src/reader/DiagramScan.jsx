import { useCallback, useEffect, useRef, useState } from 'react'
import { ScanLine, RotateCcw, ScanEye, LayoutGrid } from 'lucide-react'
import { SQUARES } from 'chess.js'
import { paint } from './pdf'
import { locatePage, newDetector, pageBox } from './diagrams'
import { Modal } from './controls'
import Setup from './Setup'
import { pieceName, setupFen, setupPieces } from './study'
import { bookSamples, matchingBoard, rememberDiagram, savedBoards } from './diagramMemory'
import { classifier, scanCandidates, grayscale, piecesFrom, readDiagram } from '../learning/recognition'
import weights from '../learning/pieces.bin?url'

const empty = []
const adjustGrid = '격자가 맞는지 확인하세요. 다른 판은 드래그해서 선택할 수 있어요.'
const drawGrid = '체스판의 왼쪽 위부터 오른쪽 아래까지 드래그하세요.'
const clamp = (n, max) => Math.max(0, Math.min(max,n))

function BoardCrop({ source, box, side = 640 }) {
  const canvas = useRef(null)
  useEffect(() => {
    const ctx = canvas.current.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source.current,box.x,box.y,box.size,box.height || box.size,0,0,side,side)
  }, [source, box, side])
  return <canvas ref={canvas} width={side} height={side} aria-label="선택한 체스판 원본" />
}

function relativeBox(canvas,box) {
  return { x:box.x/canvas.width, y:box.y/canvas.height, size:box.size/canvas.width,
    height:(box.height || box.size)/canvas.height }
}

function corrections(cells, reverse) {
  const edits = cells.flatMap((cell,i) => cell.learned
    ? [SQUARES[reverse ? 63-i : i] + ' ' + pieceName(cell.was) + ' → ' + pieceName(cell.symbol)] : [])
  return edits.slice(0,2).join(' · ') + (edits.length > 2 ? ' 외 ' + (edits.length-2) + '칸' : '')
}

function Results({ options, source, box, reverse, close, apply, retry, chooseBoard, rescan, forget }) {
  const [index, choose] = useState(0)
  const [compare, toggle] = useState(false)
  const orientation = reverse ? 'black' : 'white'
  const choices = options.length ? options : [{ cells: [] }]
  const result = choices[index]
  const saved = result.saved
  return <>
    <div className="scan-choices">
      {options.map((option,i) => <button key={i} aria-pressed={index === i} onClick={() => {
        choose(i)
        if (matchMedia('(max-width: 759px)').matches) toggle(false)
      }}>
        {saved ? '저장한 판' : option.learned ? '보정 ' + option.learned + '칸' : '후보 ' + (i+1)}
      </button>)}
      {saved && <button onClick={rescan}>다시 인식</button>}
      <button aria-pressed={compare} onClick={() => toggle(!compare)}>
        <ScanEye size={16} />{compare ? '배치 보기' : '원본 보기'}
      </button>
    </div>
    <p role="status">{saved ? '이 판에 저장한 배치와 차례를 불러왔어요. 수정한 뒤 다시 적용할 수 있어요.'
      : result.opening ? '시작 배치로 보여요. 주황색 칸은 모양과 위치를 보고 추정했으니 원본과 비교하세요.'
      : result.learned ? '이 책에서 배운 모양으로 보정했어요. ' + corrections(result.cells,reverse)
      : !options.length ? '원본을 보고 직접 배치하거나 영역을 다시 선택하세요.'
      : result.invalid ? '킹이 없거나 기물 수가 달라도 설명용 판으로 그대로 적용할 수 있어요.'
      : result.cells.some(c => c.score < .85) ? '주황색 칸은 판독이 불확실해요. 원본과 비교하고 둘 차례를 선택하세요.'
      : '원본과 배치를 비교한 뒤 둘 차례와 캐슬링 권한을 확인하세요.'}</p>
    <div className={'scan-results' + (compare ? ' comparing' : '')}>
      {compare && <div className="scan-reference">
        <strong>PDF 원본</strong>
        <BoardCrop source={source} box={box} />
      </div>}
      {/* Switching candidates or viewing the original must not discard corrections. */}
      {choices.map(({ cells },i) => {
        const { pieces, unsure } = piecesFrom(cells, reverse)
        return <div className="scan-draft" key={i} hidden={i !== index}>
          <Setup allowDiagram fen={saved?.fen || setupFen(pieces,'w','')} orientation={orientation} unsure={unsure}
            close={close} apply={fen => apply(fen,orientation,cells)} />
        </div>
      })}
    </div>
    <div className="scan-retry">
      {chooseBoard && <button className="quiet-btn" onClick={chooseBoard}><LayoutGrid size={16} />다른 판 선택</button>}
      <button className="quiet-btn" onClick={retry}><RotateCcw size={16} />영역 다시 선택</button>
    </div>
    {saved && <button className="forget-diagram" onClick={() => forget(saved.key)}>이 판의 저장 배치와 보정 삭제</button>}
  </>
}

export default function DiagramScan({ doc, page, regions = empty, index, book, problemLog, close, apply, forget, autoDetect, changeDetection }) {
  const image = useRef(null)
  const start = useRef(null)
  const detector = useRef(null)
  const scanned = useRef(null)
  const [size, setSize] = useState(null)
  const [choosing, setChoosing] = useState(regions.length > 1 && index === undefined)
  const [box, select] = useState(null)
  const [message, report] = useState('체스판을 찾고 있어요…')
  const [reverse, flip] = useState(false)
  const [options, setOptions] = useState(null)
  const [busy, setBusy] = useState(false)
  const [memory] = useState(() => ({ saved:savedBoards(book,page), samples:bookSamples(book,problemLog) }))
  const read = useCallback(async (region,force = false) => {
    scanned.current = null
    setBusy(true)
    select(region)
    setChoosing(false)
    const saved = !force && matchingBoard(memory.saved,relativeBox(image.current,region))
    if (saved) {
      const pieces = setupPieces(saved.fen)
      const black = saved.orientation === 'black'
      flip(black)
      const cells = SQUARES.map((_,i)=>({ symbol:pieces[SQUARES[black ? 63-i : i]] || '.', score:1 }))
      select(pageBox(saved,image.current))
      setOptions([{ cells, saved }])
      setBusy(false)
      return
    }
    try {
      const response = await fetch(weights)
      if (!response.ok) throw Error()
      const model = await response.arrayBuffer()
      const canvas = image.current
      if (!canvas) return
      const { width, height } = canvas
      const full = grayscale(canvas.getContext('2d').getImageData(0,0,width,height))
      if (detector.current) detector.current.postMessage({ gray:full, width, height, region,
        weights:model, samples:memory.samples }, [full.buffer,model])
      else {
        const { box, tiles } = readDiagram(full,width,height,region)
        scanned.current = tiles
        select(box)
        setOptions(scanCandidates(tiles,classifier(model),memory.samples,{ allowDiagram:true }))
        setBusy(false)
      }
    } catch {
      setBusy(false)
      report('인식 도구를 열지 못했습니다. 연결을 확인하고 다시 시도하세요.')
    }
  }, [memory])
  useEffect(() => {
    let cancelled = false, task, worker
    const canvas = image.current
    doc.getPage(page).then(async paper => {
      if (cancelled) return
      task = paint(paper, canvas, 1320, 1)
      await task.promise
      if (cancelled) return
      const { width:w, height:h } = canvas
      const boxes = regions.map(box => pageBox(box,canvas))
      setSize({ w,h,boxes })
      try { worker = newDetector() }
      catch { report(drawGrid) }
      if (worker) {
        detector.current = worker
        worker.onmessage = ({ data }) => {
          if (cancelled) return
          if (data?.options) {
            scanned.current = data.tiles
            select(data.box)
            setOptions(data.options)
            setBusy(false)
          } else if (!start.current) {
            if (data) select(old => old || pageBox(data,canvas))
            report(data ? adjustGrid : drawGrid)
          }
        }
        worker.onerror = () => {
          detector.current = null
          setBusy(false)
          report('영역을 직접 드래그해서 기물 인식을 다시 눌러 주세요.')
        }
      }
      if (boxes.length) {
        report(adjustGrid)
        if (boxes[index]) read(boxes[index])
        else select(boxes[0])
      } else if (worker) locatePage(worker,canvas)
    }).catch(() => { if (!cancelled) report('페이지를 읽지 못했습니다. 다시 시도하세요.') })
    return () => { cancelled = true; detector.current = null; task?.cancel(); worker?.terminate() }
  }, [doc,page,regions,index,read])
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
  const picking = choosing && !!size
  function confirm(fen,orientation,cells) {
    const canvas = image.current
    // Reuse the exact same aligned squares for book-specific corrections.
    const tiles = scanned.current || readDiagram(grayscale(canvas.getContext('2d')
      .getImageData(0,0,canvas.width,canvas.height)),canvas.width,canvas.height,box).tiles
    const changes = rememberDiagram(book,page,relativeBox(canvas,box),fen,orientation,tiles,cells)
    apply(fen,orientation,changes,Object.values(changes)[0].samples.length)
  }
  return <Modal className="scan-modal" title={options ? (options[0]?.saved ? '저장한 배치 확인' : '인식 결과 확인') : page + (choosing ? '쪽 체스판 선택' : '쪽 체스판 인식')} close={close}>
    <div hidden={!!options}>
      <p role="status">{picking ? '불러올 체스판을 선택하세요.' : busy ? '기물을 읽고 있어요…' : message}</p>
      {picking && <div className="diagram-list">
        {size.boxes.map((region,i) => <button key={i} onClick={() => read(region)} aria-label={i+1 + '번 판 불러오기'}>
          <BoardCrop source={image} box={region} side={320} />
          <span>{i+1}번 판{regions[i].key ? ' · 저장됨' : ''}</span>
        </button>)}
      </div>}
      <div className="scan-image" hidden={choosing || !size} style={size ? { width:'min(100%, ' + 49*size.w/size.h + 'dvh)' } : {}}
        onPointerDown={e => {
          if (!size || !e.isPrimary || busy) return
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = point(e)
        }} onPointerMove={drag} onPointerUp={e => { drag(e); start.current=null }}
        onPointerCancel={() => { start.current=null }}>
        <canvas ref={image} />
        {box && <div style={{ left:100*box.x/size.w+'%', top:100*box.y/size.h+'%', width:100*box.size/size.w+'%',
          height:100*(box.height || box.size)/size.h+'%' }} />}
      </div>
      <div className="scan-options">
        <label><input type="checkbox" checked={reverse} onChange={e => flip(e.target.checked)} />흑이 아래쪽</label>
        {choosing ? <button className="quiet-btn" onClick={() => setChoosing(false)}>직접 영역 선택</button>
          : <button className="forest-btn" disabled={busy || !box || box.size<80} onClick={() => read(box,true)}><ScanLine size={17} />{busy ? '판독 중…' : '기물 인식'}</button>}
      </div>
      <label className="auto-detect"><input type="checkbox" checked={autoDetect}
        onChange={e => changeDetection(e.target.checked)} />페이지마다 체스판 자동 감지</label>
    </div>
    {options && <Results options={options} source={image} box={box} reverse={reverse} close={close}
      apply={confirm} retry={() => setOptions(null)} forget={forget}
      rescan={() => { setOptions(null); read(box,true) }}
      chooseBoard={regions.length > 1 ? () => { setOptions(null); setChoosing(true) } : null} />}
  </Modal>
}
