import { useState } from 'react'
import { Chess } from 'chess.js'
import { ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Cpu, Lightbulb, Pencil,
  RotateCcw, Shuffle, Star, Trash2, Undo2 } from 'lucide-react'
import Board from '../Board'
import { ThemeButton } from '../themes/Appearance'
import EnginePanel from '../learning/EnginePanel'
import Setup from '../reader/Setup'
import { Modal, Tool } from '../reader/controls'
import ProblemReference from './ProblemReference'
import { checkSetup, numberedMove, replayBoard } from '../reader/study'
import { canonicalMoves, problemStep } from './grade'
import { levels, saveProblemEdit, selfCheck } from './store'

const orientation = fen => fen.split(' ')[1] === 'b' ? 'black' : 'white'
const side = fen => orientation(fen)==='black' ? '흑' : '백'

function Source({ row, source }) {
  return <div className="bank-source">
    <span>{row.title}</span>
    {row.correction && <span className="bank-correction" role="status">{row.correction==='보정 대기'
      ? '보정 대기 · 원본을 못 읽으면 책을 열거나 재처리할 때 다시 확인해요.'
      : row.correction+' · 이 책의 기물 인식에 반영했어요.'}</span>}
    <button onClick={() => source(row.bookId,row.page)}><BookOpen size={15} />문제 {row.page}쪽</button>
    {row.answerPage && <button onClick={() => source(row.bookId,row.answerPage)}>해답 {row.answerPage}쪽</button>}
  </div>
}

function Position({ game, fen, onPlay, report, hint }) {
  return <div className="mini-position">
    <Board positionKey={game.fen()} game={game} orientation={orientation(fen)} preview={hint}
      last={game.history({ verbose:true }).at(-1)} onPlay={onPlay} onMessage={report} />
  </div>
}

function Answer({ row }) {
  if (row.clip) return <img src={row.clip} alt="책에 인쇄된 해답" className="bank-answer" />
  return <p>{row.excerpt}</p>
}

function Edit({ row, shelf, save, back, remove, source }) {
  const [fen,setFen] = useState(row.fen)
  const [line,input] = useState(row.moves.join(' '))
  const [topic,categorize] = useState(row.topic)
  const [level,rate] = useState(row.level)
  const [setup,place] = useState(false)
  const [message,report] = useState('')
  let game, moves, error
  try {
    game = new Chess(checkSetup(fen))
    moves = line.trim() ? canonicalMoves(fen,line) : []
    for (const san of moves) game.move(san)
  } catch (e) { error = e.message }
  function edit(value) { input(value); report('') }
  const changed = fen !== row.fen
  const changedPieces = fen.split(' ')[0]!==row.fen.split(' ')[0]
  const onlyPosition = changed && !line.trim()
  function applyPosition(next) {
    setFen(next)
    place(false)
    if (next===fen || !line.trim()) return
    // Keep an existing answer if it is still legal after fixing the board.
    try { if (!row.review) return edit(canonicalMoves(next,line).join(' ')) } catch { /* Needs a new answer. */ }
    edit('')
  }
  const info = <>
    <Source row={row} source={source} />
    {row.review && <p>확인할 항목 · {row.review}</p>}
    {(row.clip || row.excerpt) && <details><summary>추출한 해답 보기</summary><Answer row={row} /></details>}
  </>
  if (setup || !game) return <Modal key="placement" title={'#'+row.number+' · 기물 배치'} close={back}
    className="bank-editor bank-placing">
    <div className="bank-comparison">
      <ProblemReference shelf={shelf} row={row} />
      {/* Conversion reads ranks from 8 to 1 regardless of who moves first. */}
      <Setup fen={fen} orientation="white" close={game ? () => place(false) : back} apply={applyPosition} />
    </div>
    {!game && <>
      {info}
      <div className="modal-actions"><Tool icon={Trash2} label="문제 삭제" onClick={remove} /></div>
    </>}
  </Modal>
  return <Modal title={'#'+row.number+' · '+(row.review ? '문제 검토' : '문제 수정')} close={back} className="bank-editor">
    {info}
    <div className="play-tools"><strong>{side(fen)} 선공</strong>
      <button className="quiet-btn" onClick={() => place(true)}>기물 배치 · 차례 수정</button></div>
    <Position game={game} fen={fen} report={report}
      onPlay={moves && moves.length<80 ? san => edit([...moves,san].join(' ')) : null} />
    <div className="play-tools">
      <span>양쪽 수를 순서대로 두세요.</span>
      <Tool icon={Undo2} label="한 수 무르기" onClick={() => edit(line.trim().split(/\s+/).slice(0,-1).join(' '))} />
      <Tool icon={RotateCcw} label="수순 지우기" onClick={() => edit('')} />
    </div>
    <label>정답 수순<textarea rows={2} value={line} maxLength={1200} placeholder="예시  Nf3 d5 g3"
      onChange={e => edit(e.target.value)} /></label>
    {(onlyPosition || changedPieces) && <p role="status">{changedPieces && '저장하면 고친 칸의 원본 그림을 이 책의 기물 인식에 활용해요. '}
      {onlyPosition && '정답은 나중에 입력해도 돼요.'}</p>}
    <div className="bank-meta">
      <label>유형<input value={topic} maxLength={100} onChange={e => categorize(e.target.value)} /></label>
      <label>난이도<select value={level} onChange={e => rate(e.target.value)}>{levels.map(l => <option key={l}>{l}</option>)}</select></label>
    </div>
    {(error || message) && <p role="alert">{error || message}</p>}
    <div className="modal-actions">
      <Tool icon={Trash2} label="문제 삭제" onClick={remove} />
      <button className="forest-btn" disabled={(!moves?.length && !onlyPosition) || !topic.trim() || !!error}
        onClick={() => save({ fen,moves,topic:topic.trim(),level })}><Check size={17} />{onlyPosition ? '배치만 저장' : '문제 저장'}</button>
    </div>
  </Modal>
}

function Solve({ row, change, next, shuffle, edit, close, source, analyze, labels }) {
  const [cursor,seek] = useState(0)
  const [result,setResult] = useState('')
  const [message,report] = useState('')
  const [hint,showHint] = useState('')
  const [reveal,showLine] = useState(false)
  const [engine,showEngine] = useState(false)
  const [note,write] = useState(row.note)
  const manual = !!row.review
  const [trial,put] = useState([])
  const { fen } = row
  const moves = manual ? trial : row.moves
  const game = replayBoard({ fen,moves,cursor })
  const record = outcome => {
    setResult(outcome)
    change({ ['try:'+crypto.randomUUID()]:outcome })
  }
  function play(san) {
    if (manual) {
      put([...trial.slice(0,cursor),san])
      seek(cursor+1)
      report('')
      return
    }
    const step = problemStep(row,cursor,san)
    if (!step || result) return false
    showHint('')
    seek(step.cursor)
    if (step.result) record(step.result)
    report(step.result==='wrong' ? san+'은 책에 나온 수와 달라요.' : '')
    return step.cursor !== cursor
  }
  function retry() {
    put([]); seek(0); showLine(false); setResult(''); showHint(''); report('')
  }
  function answer() {
    if (!result && !manual) record('revealed')
    showLine(true); showHint(''); report('')
  }
  const history = row.attempts
  const prompt = reveal ? '책의 해답과 비교한 뒤 직접 채점하세요.' : '스캔한 판이에요. 양쪽 수를 직접 두고 해답과 비교하세요.'
  const status = manual ? result ? labels[result]+'으로 기록했어요.' : message || prompt
    : result === 'right' ? '정답이에요!' : message || (reveal ? '수순을 눌러 해당 위치로 이동하세요.'
    : cursor ? '다음 수를 두세요.' : side(fen)+'의 수를 찾아보세요.')
  const title = '#'+row.number+' · '+side(fen)+' 차례'
  return <Modal title={title} close={close} className="bank-solve">
    <div className="bank-layout">
      <Position game={game} fen={fen} onPlay={result || (manual && reveal) ? null : play} report={report} hint={hint} />
      <section>
        <div className="play-tools">
          <strong>{row.topic}{row.level!=='미분류' && ' · '+row.level}</strong>
          <ThemeButton />
          <Tool icon={Star} label="즐겨찾기" aria-pressed={row.star} onClick={() => change({ star:!row.star })} />
          <Tool icon={Pencil} label="문제 수정" onClick={edit} />
        </div>
        <p className={'bank-status '+result} role="status">{status}</p>
        <div className="bank-actions">
          {manual && !result ? <Tool icon={Undo2} label="무르기" disabled={!cursor || reveal}
            onClick={() => { put(trial.slice(0,cursor-1)); seek(cursor-1) }} /> :
            !result ? <button className="quiet-btn" onClick={() => {
            const move = new Chess(game.fen()).move(moves[cursor])
            showHint(move.lan)
            report(move.from+' 칸에서 시작해요.')
          }}><Lightbulb size={16} />힌트</button> :
            <button className="quiet-btn" onClick={retry}><RotateCcw size={16} />다시 풀기</button>}
          {!reveal && <button className="quiet-btn" onClick={answer}>정답 보기</button>}
          <Tool label="Stockfish 분석" icon={Cpu} onClick={() => showEngine(true)} />
        </div>
        {reveal && <>
          <div className="bank-line">
            <Tool label="이전 수" icon={ChevronLeft} disabled={!cursor} onClick={() => seek(cursor-1)} />
            {moves.map((san,i) => <button key={i} aria-pressed={cursor===i+1}
              onClick={() => seek(i+1)}>{numberedMove(fen,san,i)}</button>)}
            <Tool label="다음 수" icon={ChevronRight} disabled={cursor===moves.length} onClick={() => seek(cursor+1)} />
          </div>
          {manual ? <>
            <Answer row={row} />
            {!result && <div className="bank-actions">
              <button className="quiet-btn" onClick={() => record('wrong')}>오답 기록</button>
              <button className="quiet-btn" disabled={!moves.length} onClick={() => record('right')}>정답 기록</button>
              <button className="quiet-btn" onClick={retry}>다시 풀기</button>
            </div>}
          </> : (row.clip || row.excerpt) && <details><summary>책의 해답</summary><Answer row={row} /></details>}
        </>}
        <div className="bank-actions">
          <button className="forest-btn" onClick={next || close}>{next ? '다음 문제' : '목록으로'}<ArrowRight size={16} /></button>
          {shuffle && <Tool icon={Shuffle} label="무작위 문제" onClick={shuffle} />}
        </div>
        <Source row={row} source={source} />
        <small className="bank-id">{row.id} · {manual ? '직접 채점 · 연필로 수정 가능' : moves.length===1 ? '첫 수 채점' : '책의 수순 '+Math.ceil(moves.length/2)+'수 채점'}</small>
        <details>
          <summary>메모{row.note && ' 있음'} · 기록 {history.length}회</summary>
          <textarea rows={3} aria-label="문제 메모" placeholder="나만의 풀이 메모" value={note}
            maxLength={4000} onChange={e => write(e.target.value)} />
          <button className="quiet-btn" disabled={row.note===note} onClick={() => change({ note })}>메모 저장</button>
          {[...history].reverse().map((entry,i) =>
            <p key={i}>{new Date(entry.at).toLocaleString('ko-KR')} · {labels[entry.value]}</p>)}
        </details>
      </section>
    </div>
    {engine && <EnginePanel game={game} orientation={orientation(fen)} close={() => showEngine(false)}
      apply={(moves,cursor) => analyze({ fen:game.fen(),moves,cursor,orientation:orientation(fen) })} />}
  </Modal>
}

export default function Problem(props) {
  const { row,change,source,close } = props
  const [editing,edit] = useState(false)
  const [removing,remove] = useState(false)
  // Check remote moves before mounting an interactive board.
  let valid = false
  try {
    valid = row.review ? selfCheck(row) && !!checkSetup(row.fen) :
      !!row.moves.length && canonicalMoves(row.fen,row.moves.join(' ')).join(' ') === row.moves.join(' ')
  } catch { /* Allow the position to be fixed in Setup. */ }
  if (removing) return <Modal title="문제 삭제" close={() => remove(false)}>
    <p>문제은행에서 {row.title} #{row.number} 문제를 삭제할까요? 원본 PDF는 유지돼요. 다시 변환해도 이 문제는 제외돼요.</p>
    <div className="modal-actions"><button className="quiet-btn" onClick={() => remove(false)}>취소</button>
      <button className="forest-btn" onClick={() => { change({ deleted:true }); close() }}>삭제</button></div>
  </Modal>
  if (editing || !valid) return <Edit row={row} shelf={props.shelf} source={source} remove={() => remove(true)}
    back={!valid ? close : () => edit(false)} save={value => {
      saveProblemEdit(props.shelf,row,value)
      if (!value.moves.length) close()
      else edit(false)
    }} />
  return <Solve {...props} edit={() => edit(true)} />
}
