import { useEffect, useState } from 'react'
import { Pause, Play, RotateCcw, ListPlus, ArrowRight } from 'lucide-react'
import Board from '../Board'
import { Modal, Tool } from '../reader/controls'
import { replayBoard, numberedMove } from '../reader/study'
import { analyze, verdict } from './engine'

function Candidate({ fen, orientation, line, apply, quiz }) {
  const [cursor, seek] = useState(0)
  const [playing, play] = useState(false)
  const { moves, arrows } = line || { moves: [], arrows: [] }
  const game = replayBoard({ fen, moves, cursor })
  useEffect(() => {
    if (!playing) return
    const id = setTimeout(() => {
      seek(cursor + 1)
      if (cursor + 1 >= moves.length) play(false)
    }, 800)
    return () => clearTimeout(id)
  }, [cursor, playing, moves.length])
  return <>
    <div className="mini-position" inert>
      <Board game={game} last={game.history({ verbose:true }).at(-1)} orientation={orientation} preview={arrows[cursor]} />
    </div>
    {line && <div className="play-tools">
      <Tool label="처음부터" icon={RotateCcw} onClick={() => { play(false); seek(0) }} />
      <Tool label={playing ? '일시정지' : '수순 재생'} icon={playing ? Pause : Play} onClick={() => {
        if (cursor === moves.length) seek(0)
        play(!playing)
      }} />
      <span>{cursor} / {moves.length}</span>
      {quiz && <Tool label="분석 수순으로 문제 만들기" icon={ListPlus} onClick={() => quiz({ fen, moves, cursor: 0 })}>문제</Tool>}
      <Tool label="선택 수순 적용" icon={ArrowRight} onClick={() => apply(moves, cursor || 1)}>적용</Tool>
    </div>}
  </>
}

function Search({ fen, last, orientation, depth, apply, quiz }) {
  const [result, set] = useState({ lines: [] })
  const [index, choose] = useState(0)
  const { lines, before, checking, done, error } = result
  const previous = last?.before
  useEffect(() => {
    try {
      return analyze(fen, previous, depth, patch => set(old => ({ ...old, ...patch })))
    } catch (e) {
      const timer = setTimeout(() => set({ lines: [], error: e.message }), 0)
      return () => clearTimeout(timer)
    }
  }, [fen, previous, depth])
  const selected = lines[index] || lines[0]
  const review = verdict(before, lines[0], last)
  return <>
    <div className="engine-meter"><span style={{ width: 100 / (1 + Math.exp(-(lines[0]?.cp || 0)/250)) + '%' }} /></div>
    <div className="engine-status">
      <strong>{lines[0] ? '백 기준 ' + lines[0].label : 'Stockfish 19'}</strong>
      <span role="status">{error ? '중단됨' : done ? '분석 완료' : checking ? '직전 수 비교 중…' :
        lines[0] ? '깊이 ' + lines[0].depth + ' / ' + depth : '엔진 준비 중…'}</span>
    </div>
    {error && <p role="alert">{error}</p>}
    {review && <p>직전 수 <b>{last.san} · {review}</b> {before.moves[0] !== last.san && ' / 추천 ' + before.moves[0]}</p>}
    <Candidate key={selected?.moves.join(' ') || 'initial'} fen={fen} orientation={orientation} line={selected} apply={apply} quiz={quiz} />
    <div className="candidate-lines">
      {lines.map((line, i) => <button key={i} onClick={() => choose(i)} aria-pressed={i === index}>
        <b>{line.label}</b><span>{line.moves.map((san,n) => numberedMove(fen,san,n)).join(' ')}</span>
      </button>)}
    </div>
    {done && !lines.length && <p>이 위치에는 제안할 수가 없어요.</p>}
    <p>후보 수를 골라 재생해 보세요. 적용하면 기보에 수순이 추가되고, 재생한 위치부터 이어 둘 수 있어요.</p>
  </>
}

export default function EnginePanel({ game, orientation, apply, quiz, close }) {
  const [depth, change] = useState(12)
  const [enabled, toggle] = useState(true)
  return <Modal title="Stockfish 분석" className="engine-modal" close={close}>
    <div className="engine-settings">
      <label>깊이 <select aria-label="분석 깊이" value={depth} onChange={e => change(Number(e.target.value))}>
        {[8,12,16,20].map(n => <option key={n} value={n}>{n}</option>)}
      </select></label>
      <button className="quiet-btn" onClick={() => toggle(!enabled)}>{enabled ? '엔진 끄기' : '엔진 켜기'}</button>
    </div>
    {game.isCheckmate() || game.isStalemate() ? <p>{game.isCheckmate() ? '체크메이트' : '스테일메이트'}로 종료된 포지션입니다.</p> :
      enabled && <Search key={game.fen() + depth} fen={game.fen()} orientation={orientation}
        last={game.history({ verbose: true }).at(-1)} depth={depth} apply={apply} quiz={quiz} />}
    <p className="engine-license">이 기기에서 실행 · Stockfish.js 19 Lite · <a href={import.meta.env.BASE_URL + 'assets/stockfish/Copying.txt'}
      target="_blank" rel="noreferrer">GPLv3</a> · <a href="https://github.com/nmrugg/stockfish.js/tree/v19.0.2" target="_blank" rel="noreferrer">소스 코드</a></p>
  </Modal>
}
