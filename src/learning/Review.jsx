import { useEffect, useState } from 'react'
import { BookOpen, Check, ChevronRight, ListPlus, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import Board from '../Board'
import { Modal, Tool } from '../reader/controls'
import { numberedMove, replayBoard } from '../reader/study'
import { cardsFor, schedule } from './records'

const notation = ({ moves, fen }) => moves.map((m, i) => numberedMove(fen, m, i)).join(' ')
const side = fen => fen.split(' ')[1] === 'w' ? '백' : '흑'
const date = time => new Date(time).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })
function from(board, cursor) {
  return { fen: replayBoard({ ...board, cursor }).fen(), cursor: 0, moves: board.moves.slice(cursor, cursor + 30) }
}

function PracticeBoard({ line, cursor, onPlay, onMessage, preview }) {
  const game = replayBoard({ ...line, cursor })
  return <div className="mini-position">
    <Board positionKey={game.fen()} orientation={side(line.fen) === '백' ? 'white' : 'black'} game={game}
      last={game.history({ verbose:true }).at(-1)} onMessage={onMessage} onPlay={onPlay} preview={preview} />
  </div>
}

export function CreateCard({ board, save, close }) {
  const [start, choose] = useState(Math.max(0, board.cursor - Number(board.cursor === board.moves.length)))
  const [line, change] = useState(() => from(board, start))
  const [prompt, edit] = useState('')
  const [message, report] = useState('')
  const moves = line.moves
  const update = moves => { report(''); change({ ...line, moves }) }
  return <Modal title="복습 문제 만들기" close={close}>
    <label>질문<input placeholder="이 위치에서 가장 좋은 수는?" maxLength={240}
      value={prompt} onChange={e => edit(e.target.value)} /></label>
    <label>문제 시작 위치
      <select value={start} onChange={e => {
        const n = Number(e.target.value)
        choose(n)
        change(from(board,n))
        report('')
      }}>
        <option value={0}>시작 위치</option>
        {board.moves.map((m,i) => <option key={i} value={i+1}>{numberedMove(board.fen,m,i)} 이후</option>)}
      </select>
    </label>
    <p>{side(line.fen)}으로 풀어요. 아래 판에서 정답 수순을 이어 두세요. 상대 수는 복습할 때 자동으로 두어집니다.</p>
    <PracticeBoard line={line} cursor={moves.length} onMessage={report}
      onPlay={san => {
        if (moves.length < 30) return update([...moves,san])
        report('한 문제에 최대 30수까지 저장할 수 있어요.')
        return false
      }} />
    <div className="play-tools">
      <span>정답 수순 · {moves.length} / 30</span>
      <Tool icon={Undo2} label="정답 무르기" disabled={!moves.length} onClick={() => update(moves.slice(0,-1))} />
      <Tool icon={RotateCcw} label="정답 수순 지우기" disabled={!moves.length} onClick={() => update([])}>다시 두기</Tool>
    </div>
    <p className="answer-line">{notation(line) || '정답을 한 수 이상 두세요.'}</p>
    {message && <p role="alert">{message}</p>}
    <button className="forest-btn wide" disabled={!moves.length}
      onClick={() => save({ ...line, prompt: prompt.trim() || '이 위치에서 가장 좋은 수는?' })}><Check size={17} />연습에 저장</button>
  </Modal>
}

function Solve({ card, shelf, close, next, source }) {
  const [cursor, seek] = useState(0)
  const [message, report] = useState('')
  const [result, set] = useState(null)
  const [removing, remove] = useState(false)
  const { key, bookId, id, page, moves, title, prompt } = card
  function play(san) {
    if (result) return false
    const correct = moves[cursor] === san
    const step = Math.min(moves.length, cursor + 2)
    if (correct) seek(step)
    if (correct && step < moves.length) return
    const history = [...card.history, { at: Date.now(), correct }]
    shelf.change(bookId, { ['answer:' + page + ':' + id + ':' + crypto.randomUUID()]: correct })
    set({ correct, ...schedule(history) })
    return correct
  }
  const hint = result && !result.correct ? replayBoard({ ...card, cursor }).move(moves[cursor]).lan : null
  const total = Math.ceil(moves.length / 2)
  return <Modal title={side(card.fen) + ' 차례 · ' + Math.min(Math.floor(cursor / 2) + 1, total) + ' / ' + total} close={close}>
    <button className="source-link" onClick={() => source(bookId,page)}><BookOpen size={16} />{title} · {page}쪽</button>
    <h3>{prompt}</h3>
    <PracticeBoard line={card} cursor={cursor} onPlay={result ? null : play} onMessage={report} preview={hint} />
    {result ? <>
      <p role="status"><b>{result.correct ? '정답이에요. 다음 복습은 ' + date(result.due) + '이에요.' : '저장한 수와 달라요. 다시 풀어 보세요.'}</b></p>
      <p className="answer-line">{notation(card)}</p>
      <div className="modal-actions">
        <button className="quiet-btn" onClick={() => { seek(0); report(''); set(null) }}>다시 풀기</button>
        <button className="forest-btn" onClick={next || close}>{next ? '다음 문제' : '완료'}</button>
      </div>
    </> : <p role="status">{message || (cursor ? notation({ ...card, moves:moves.slice(0,cursor) }) : '판 위에서 저장해 둔 수를 찾아보세요.')}</p>}
    {!removing ? <Tool icon={Trash2} label="문제 삭제" onClick={() => remove(true)} /> :
      <div className="modal-actions"><button className="quiet-btn" onClick={() => remove(false)}>취소</button>
        <button className="quiet-btn" onClick={() => { shelf.change(bookId,{ [key]: null }); close() }}>이 문제 삭제</button></div>}
  </Modal>
}

export default function Review({ shelf, source, library, initialCard }) {
  const [filter, change] = useState('due')
  const [active, select] = useState(initialCard)
  const [now, refresh] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => refresh(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const all = cardsFor(shelf.library())
  const due = all.filter(c => c.due <= now || !c.streak)
  const wrong = all.filter(c => c.history.at(-1)?.correct === false)
  const list = { all, due, wrong }[filter]
  const current = all.find(c => c.id === active)
  const next = due.find(c => c.id !== active)
  return <main className="library-view learn-view">
    <div className="shelf-content">
      <div className="reading-feature">
        <div className="feature-text">
          <div className="feature-kicker"><ListPlus size={17} />내 책에서 만든 문제</div>
          <h2>오늘의 복습 {due.length}문제</h2>
          <p>{!all.length ? '책을 열고 체스판 위의 문제 추가 버튼을 눌러 보세요.' :
            due.length ? '저장한 수를 맞히면 1일, 3일, 7일, 14일 간격으로 다시 만나요.' :
              '오늘 복습을 마쳤어요. 다음 복습은 ' + date(all[0].due) + '이에요.'}</p>
          <button onClick={() => due.length ? select(due[0].id) : library()}>
            {due.length ? '복습 시작' : '서재로 가기'} <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="learn-switch">
        {[[due,'due','오늘'],[wrong,'wrong','오답'],[all,'all','전체']].map(([cards,key,label]) =>
          <button key={key} aria-pressed={key === filter} onClick={() => change(key)}>{label} {cards.length}</button>)}
      </div>
      {!list.length && <p className="muted">이 목록에 남은 문제가 없어요.</p>}
      {list.map(card => <div className="study-row" key={card.id}>
        <button className="study-item" onClick={() => select(card.id)}>
          <small>{side(card.fen)} 차례 · {!card.history.length ? '새 문제' : !card.streak ? '다시 풀기' : date(card.due) + ' 복습'}</small>
          <b>{card.prompt}</b>
          <span>{card.title} · {card.page}쪽</span>
        </button>
        <Tool icon={BookOpen} label="원문으로 이동" onClick={() => source(card.bookId,card.page)} />
      </div>)}
    </div>
    {current && <Solve key={current.id} card={current} shelf={shelf} source={source}
      close={() => select(null)} next={next && (() => select(next.id))} />}
  </main>
}
