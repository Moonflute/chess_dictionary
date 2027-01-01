import { useImperativeHandle, useMemo, useState } from 'react'
import Board from './Board'
import Icon from './Icon'
import { lookup } from './library'
import { moveKey, moveLabel, notation, replay } from './position'
import { answer, begin, limitOf } from './practice.js'

const sides = { both: '양쪽', white: '백만', black: '흑만' }

export default function Practice({ ref, data, study, previous, save, close, review, retry }) {
  const { item, moves } = study
  const guide = data.guides.find(g => g.id === item.family)
  const [session, setSession] = useState(() => begin(item, 'both', { retry: retry ? previous.missed : null }))
  const [orientation, orient] = useState('white')
  const [message, report] = useState('')
  const { cursor, index, done, last, side, hint, wrong, missed, questions } = session
  // A 3D visit can replay only the part already played in this exercise.
  useImperativeHandle(ref, () => ({
    line: { moves: moves.slice(0, cursor), cursor }, orientation,
  }), [moves, cursor, orientation])
  const game = useMemo(() => replay(moves, cursor), [moves, cursor])
  const history = useMemo(() => game.history({ verbose: true }), [game])
  const expected = moves[cursor]
  const target = hint && game.moves({ verbose: true }).find(move => move.san === expected)
  const label = ply => moveLabel(moves[ply], ply)
  const explanation = ply => item.byStep[ply + 1] || lookup(data, history.slice(0, ply + 1)).note
  const stop = limitOf(item)
  const remaining = previous?.missed || []
  const fromHere = study.cursor > 0 && study.cursor < stop && begin(item, side, { from: study.cursor })

  function start(next) {
    setSession(next)
    orient(next.side === 'black' ? 'black' : 'white')
    report('')
    window.scrollTo(0, 0)
  }

  function play(san) {
    if (done) return false
    const next = answer(item, session, san)
    if (next.done) save(next)
    report('')
    setSession(next)
    return !next.wrong
  }

  const white = game.turn() === 'w'
  const status = done ? '연습 완료' : (white ? '백' : '흑') + ' 차례' + (game.isCheck() ? ' · 체크' : '')
  const turn = Math.floor(cursor / 2) + 1
  const feedback = message || (wrong ? wrong + '도 합법수입니다. 선택한 수순을 다시 떠올려 보세요.'
    : hint ? '화살표를 따라 ' + label(cursor) + '를 두세요.'
      : done ? '힌트 없이 한 번에 맞힌 수 ' + (index - missed.length) + ' / ' + index
        : turn + '수째, ' + (white ? '백' : '흑') + '의 수를 두세요.')

  return <>
    <section className="workspace" aria-label="연습 체스판">
      <div className="board-head">
        <div className="turn"><i className={'stone ' + (white ? 'white' : 'black')} />{status}</div>
        <button className="return" onClick={close}>해설 복귀</button>
        <button onClick={() => orient(orientation === 'white' ? 'black' : 'white')}>
          <Icon name="flip" size={17} />판 뒤집기
        </button>
      </div>
      <div>
        <Board positionKey={orientation + game.fen()} game={game} last={history.at(-1)} orientation={orientation}
          preview={target ? moveKey(target) : null} onPlay={done ? undefined : play} onMessage={report} />
      </div>
      <div className="practice-feedback" role="status">
        <span>{feedback}</span>
        {!done && <button className="secondary" disabled={hint} onClick={() => play(null)}>힌트</button>}
      </div>
      <progress value={index} max={questions.length} aria-label="연습 진행률" />
    </section>
    <aside aria-label="수순 연습">
      <div className="pane guide practice">
        <div className="guide-top"><span className="muted">{session.retry ? '다시 풀기' : '수순 연습'}</span>
          <span className="eco">{index} / {questions.length}</span></div>
        <h1>{guide.shortTitle} 연습</h1>
        <p>{item.label}{item.annotated ? ' · 해설 구간 ' + item.annotated / 2 + '수까지' : ''}</p>
        <div className="guide-tabs" role="group" aria-label="연습 진영">
          {Object.entries(sides).map(([key, name]) => <button key={key}
            aria-pressed={!session.retry && side === key} onClick={() => {
              if (session.retry || side !== key) start(begin(item, key))
            }}>{name}</button>)}
        </div>
        <p className="muted">{session.retry ? '다시 볼 장면으로 자동 이동합니다. 진영을 고르면 전체 수순을 연습합니다.'
          : (side === 'both' ? '백과 흑을 번갈아 두세요.' : '상대 수는 자동으로 둡니다.') + ' 다른 진영을 고르면 처음부터 시작합니다.'}</p>
        <p className="practice-score">{notation(moves.slice(0, cursor)) || '시작 국면'}</p>
        {last !== null && <div className="answer-note" aria-live="polite">
          <p className="note"><b>{label(last)}</b>{explanation(last)}</p>
          {!session.retry && cursor > last + 1 && <p className="note"><b>{label(cursor - 1)}</b>{explanation(cursor - 1)}</p>}
        </div>}
        {done && <><h2>연습 결과</h2>
          <p>첫 시도 정답 {index - missed.length}개 · 다시 볼 수 {missed.length}개</p>
          {missed.length > 0 && <div className="stops">해설 열기
            {missed.map(i => <button key={i} onClick={() => review(i + 1)}>{label(i)}</button>)}
          </div>}
        </>}
        <div className="study-actions">
          {!!remaining.length && !session.retry && <button className="primary"
            onClick={() => start(begin(item, 'both', { retry: remaining }))}>다시 풀기 {remaining.length}개</button>}
          {session.retry && done && !!missed.length && <button className="primary"
            onClick={() => start(begin(item, 'both', { retry: missed }))}>다시 풀기 {missed.length}개</button>}
          <button className="secondary" onClick={() => start(begin(item, side))}>처음부터</button>
          {fromHere && <button className="secondary" onClick={() => start(fromHere)}>보던 장면부터</button>}
        </div>
        <p className="muted">선택한 기보와 같은 수를 두면 넘어갑니다. 다른 수를 두거나 힌트를 본 장면은 한 번만 기록해요. 연습을 마치면 결과를 저장하고 Drive 연결 시 동기화해요.</p>
      </div>
    </aside>
  </>
}
