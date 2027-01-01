import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, ScanText } from 'lucide-react'
import Board from '../Board'
import { ThemeButton } from '../themes/Appearance'
import { DrawButton, DrawingActions, DrawingTools } from './BoardDrawing'
import { useBoardMarks } from './useBoardMarks'
import { Modal, Tool } from './controls'
import { replayBoard } from './study'
import { moveChoices, moveText, parseNotation, playable, previewAt, startingPoints } from './notation'
import { scanText } from './scanText'

function lineName(line, i) {
  return (line.fork ? '변화 ' : '수순 ') + (i+1)
}

export function MovePicker({ doc, page, data, replace, board, saved, continuation, target, close, open }) {
  const points = useMemo(()=>startingPoints(board,saved,continuation),[board,saved,continuation])
  const [pointIndex, setPoint] = useState(()=>target==null ? 0 :
    Math.max(0,points.findIndex(p=>previewAt(p,data.lines,target))))
  const point = points[pointIndex] || points[0]
  const [progress, setProgress] = useState(null)
  const [error, report] = useState('')
  const [draft, edit] = useState(null)
  const task = useRef(null)
  useEffect(()=>()=>task.current?.abort(),[])
  const lines = useMemo(()=>data ? playable(data.lines,point.fen) : [],[data,point])
  const valid = lines.filter(l=>l.moves.length>l.fork)

  async function recognize() {
    const controller = new AbortController()
    task.current = controller
    report('')
    setProgress(0)
    try {
      const result = await scanText(doc,page,controller.signal,setProgress)
      if (!controller.signal.aborted) replace(result)
    } catch {
      if (!controller.signal.aborted) report('스캔본을 읽지 못했어요. 기보를 직접 입력할 수 있어요.')
    } finally {
      if (!controller.signal.aborted) setProgress(null)
    }
  }

  return <Modal className="move-picker" title={page+'쪽 본문 기보'} close={close}>
    <p>시작할 위치와 수순을 고르세요. 재생 중에는 두던 기보가 그대로 남아요.</p>
    <label>시작 위치
      <select value={pointIndex} onChange={e=>setPoint(Number(e.target.value))}>
        {points.map(({ label,fen },i)=><option key={i} value={i}>
          {label} · {fen.split(' ')[1]==='b' ? '흑' : '백'} 차례
        </option>)}
      </select>
    </label>
    {draft!==null ? <>
      <label>기보 입력 또는 수정
        <textarea value={draft} rows={6} maxLength={16000} placeholder="1. e4 e5 2. Nf3 Nc6 (2... d6)"
          onChange={e=>edit(e.target.value)} />
      </label>
      <div className="modal-actions">
        <button className="quiet-btn" onClick={()=>{ edit(null); report('') }}>취소</button>
        <button className="forest-btn" onClick={()=>{
          const parsed = parseNotation(draft,true)
          if (!parsed.length) return report('읽을 수 있는 기보가 없어요. 예시처럼 수를 입력하세요.')
          replace({ lines:parsed, links:[], origin:'manual', text:draft })
          edit(null)
          report('')
        }}>기보 읽기</button>
      </div>
    </> : progress!==null ? <div className="ocr-progress">
      <p role="status">{progress ? '기기에서 기보를 읽고 있어요 · '+progress+'%' : '문자 인식을 준비하고 있어요…'}</p>
      <progress value={progress} max="100" />
      <button className="quiet-btn" onClick={()=>{ task.current.abort(); setProgress(null) }}>인식 중지</button>
    </div> : <>
      {!data ? <p role="status">본문을 읽고 있어요…</p> :
        !lines.length ? <p role="status">{data.origin==='ocr' ? '스캔본에서 기보를 찾지 못했어요. 읽은 내용을 수정해 보세요.'
          : '텍스트에서 기보를 찾지 못했어요. 이미지로 된 책은 스캔본 읽기를 눌러 주세요.'}</p>
          : <div className="book-lines">
            {lines.map((line,i)=>{
              const { tokens, fork, moves } = line
              const start = tokens.findIndex(t=>t.id===target)
              const selected = start>=fork
              return <button key={i} disabled={moves.length<=fork} className={selected ? 'picked' : ''}
                onClick={()=>open({ point,lines:valid,index:valid.indexOf(line),step:selected && start<moves.length ? start+1 : fork+1 })}>
                <strong>{lineName(line,i)} · {moves.length}수{moves.length>fork && <ArrowRight size={16} />}</strong>
                <span>{tokens.slice(fork).map((t,n)=><span key={t.id} className={n+fork>=moves.length ? 'blocked' : ''}>
                  {moveText(line,n+fork)}{' '}
                </span>)}</span>
                {line.error && <small>{line.error}</small>}
              </button>
            })}
          </div>}
      {data?.origin==='ocr' && <p>스캔본은 기호를 잘못 읽을 수 있어요. 인쇄된 수와 비교하세요.</p>}
      <div className="move-sources">
        <button className="quiet-btn" onClick={recognize}><ScanText size={16} />스캔본 읽기</button>
        <button className="quiet-btn" onClick={()=>{ edit(data?.text.slice(0,16000) || ''); report('') }}>직접 입력 · 수정</button>
      </div>
      {data && data.origin!=='pdf' && <button className="inline-link" onClick={()=>replace(null)}>PDF 원문으로 되돌리기</button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}

export function Playback({ board, update, preview, setPreview, close, keep, bookZoom }) {
  const { point,lines,index,step,running } = preview
  const line = lines[index]
  const total = line.moves.length
  const choices = moveChoices(lines,index,step)
  const fork = choices.length ? choices[0].step-1 : 0
  const context = preview.carried ? '앞쪽 기보' : point.continued ? '이전 쪽에서 계속' : '본문 기보'
  const game = useMemo(()=>replayBoard({ fen:point.fen,moves:line.moves,cursor:step }),[point,line,step])
  const marks = useBoardMarks(board,update,game.fen())
  const strip = useRef(null)
  const jump = n=>setPreview({ ...preview,step:n,running:false })
  const pause = () => { if (running) jump(step) }
  useEffect(()=>{
    const active = strip.current.querySelector('[aria-current]')
    strip.current.scrollLeft = active ? active.offsetLeft-strip.current.clientWidth/2 : 0
  },[step,index])
  useEffect(()=>{
    if (!running) return
    const timer = setTimeout(()=>{
      if (document.hidden || document.querySelector('dialog[open]')) setPreview({ ...preview,running:false })
      else setPreview({ ...preview,step:step+1,running:step+1<total })
    },1100)
    return ()=>clearTimeout(timer)
  },[preview,running,setPreview,step,total])

  return <section className="study-board playback" aria-label="본문 기보 재생" onKeyDown={marks.onKeyDown}>
    {marks.active ? <DrawingTools marks={marks} /> : <div className="board-toolbar">
      {lines.length>1 ? <select aria-label="수순 선택" value={index} onChange={e=>{
        const next = Number(e.target.value)
        setPreview({ ...preview,index:next,step:lines[next].fork+1,running:false })
      }}>
        {lines.map((l,i)=><option key={i} value={i}>{!i && point.continued ? '이어 읽기' : lineName(l,i)} · {moveText(l,l.fork)}</option>)}
      </select> : <strong>{context}</strong>}
      <DrawButton marks={marks} onStart={pause} />
      <ThemeButton />
      <Tool label="원래 포지션으로 복귀" icon={RotateCcw} onClick={close}><span>복귀</span></Tool>
      <button className="active" onClick={keep}>이어서 두기</button>
    </div>}
    <div className="board-size" onPointerDownCapture={e => { if (e.button===2) pause() }}>
      <Board bookZoom={bookZoom} marks={marks} positionKey={game.fen()+marks.active} game={game} last={game.history({ verbose:true }).at(-1)}
        orientation={point.line.orientation || 'white'} onMessage={()=>{}} />
      {step===total && line.error && <div className="floating-message" role="status">{line.error}</div>}
    </div>
    {choices.length ? <div className="move-row choice-row" role="group" aria-label="후보수 비교">
      <span>후보수</span>
      <div className="move-strip" ref={strip}>
        <button aria-label="후보수 직전 위치" aria-current={step===fork ? 'step' : undefined}
          onClick={()=>jump(fork)}>{fork ? moveText(line,fork-1) : '분기점'}</button>
        {choices.map(choice=><button key={choice.san} aria-label={'후보수 '+choice.san}
          aria-current={step===choice.step && line.moves[fork]===choice.san ? 'step' : undefined}
          onClick={()=>setPreview({ ...preview,index:choice.index,step:choice.step,running:false })}>
          {choice.san}
        </button>)}
      </div>
    </div> : <div className="move-row">
      <div className="move-strip" ref={strip}>
        {line.moves.map((_,i)=><button key={i} aria-current={i+1===step ? 'step' : undefined}
          className={i>=step ? 'future' : ''} onClick={()=>jump(i+1)}>{moveText(line,i)}</button>)}
      </div>
      <span aria-live="polite">{step} / {total}</span>
    </div>}
    {marks.active ? <DrawingActions marks={marks} /> : <div className="board-actions">
      <Tool label="수순 처음" icon={ChevronFirst} disabled={!step} onClick={()=>jump(0)} />
      <Tool label="이전 수" icon={ChevronLeft} disabled={!step} onClick={()=>jump(step-1)} />
      <Tool label={running ? '일시 정지' : '자동 재생'} icon={running ? Pause : Play} onClick={()=>
        setPreview({ ...preview,step:step===total ? 0 : step,running:!running })} />
      <Tool label="다음 수" icon={ChevronRight} disabled={step===total} onClick={()=>jump(step+1)} />
      <Tool label="수순 끝" icon={ChevronLast} disabled={step===total} onClick={()=>jump(total)} />
    </div>}
  </section>
}
