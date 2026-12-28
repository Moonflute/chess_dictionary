import { useState } from 'react'
import { Chess, DEFAULT_POSITION } from 'chess.js'
import { Clipboard, RotateCcw } from 'lucide-react'
import StudyBoard from '../reader/StudyBoard'
import { checkSetup, moveBoard, replayBoard, startingBoard } from '../reader/study'

export default function Analysis({ board, update }) {
  const [input, edit] = useState('')
  const [message, report] = useState('')
  function load() {
    try {
      let fen, moves = []
      if (input.trim().split(/\s/)[0].split('/').length === 8) {
        fen = checkSetup(input.trim())
      } else {
        const game = new Chess()
        game.loadPgn(input.trim())
        moves = game.history()
        if (!moves.length) throw Error()
        fen = checkSetup(game.history({ verbose:true })[0].before)
      }
      const line = { fen, moves, cursor: moves.length }
      replayBoard(line)
      update(moveBoard(board, { type: 'branch', line }))
      report('체스판에 불러왔어요.')
    } catch { report('FEN 배치나 PGN 수순을 확인하세요.') }
  }
  const game = replayBoard(board)
  async function copy(value) {
    try { await navigator.clipboard.writeText(value); report('복사했어요.') }
    catch { edit(value); report('아래 상자에서 직접 복사하세요.') }
  }
  return <main className="library-view learn-view">
    <div className="shelf-content analysis-layout">
      <StudyBoard board={board} update={update} />
      <div className="study-card">
        <h1>자유 분석</h1>
        <p>직접 두거나 기보를 불러온 뒤 판 위의 분석 버튼을 누르세요. 이 판은 현재 세션에서만 유지돼요.</p>
        <div className="learn-switch">
          <button onClick={() => copy(game.fen())}><Clipboard size={16} />FEN</button>
          <button disabled={!board.moves.length} onClick={() => copy(replayBoard({ ...board, cursor: board.moves.length }).pgn())}>
            <Clipboard size={16} />PGN</button>
          <button onClick={() => {
            update(moveBoard(board,{ type:'branch', line:startingBoard }))
            report('')
            edit('')
          }} disabled={!board.moves.length && board.fen === DEFAULT_POSITION}><RotateCcw size={16} />첫 배치</button>
        </div>
        <textarea rows={5} value={input} aria-label="FEN 또는 PGN" placeholder="FEN 또는 PGN 붙여넣기"
          onChange={e => { edit(e.target.value); report('') }} />
        <button className="forest-btn wide" disabled={!input.trim()} onClick={load}>체스판에 불러오기</button>
        {message && <p role="status">{message}</p>}
      </div>
    </div>
  </main>
}
