import { Chess } from 'chess.js'
import { checkSetup } from '../reader/study.js'

// UCI scores are relative to the side to move. All values shown in the app are White's.
export function readInfo(text, fen) {
  const depth = Number(text.match(/\bdepth (\d+)/)?.[1])
  const rank = Number(text.match(/\bmultipv (\d+)/)?.[1] || 1)
  const score = text.match(/\bscore (cp|mate) (-?\d+)\b/)
  const pv = text.split(' pv ')[1]
  if (!depth || !score || !pv || rank > 3 || /bound\b/.test(text)) return
  const game = new Chess(fen)
  const mate = score[1] === 'mate'
  const value = Number(score[2]) * (game.turn() === 'w' ? 1 : -1)
  const cp = mate ? Math.sign(value) * (100000 - Math.abs(value)) : value
  const label = (value > 0 ? '+' : '') + (mate ? (value < 0 ? '−' : '') + 'M' + Math.abs(value) : (cp / 100).toFixed(2))
  const moves = [], arrows = []
  for (const move of pv.trim().split(/\s+/).slice(0, 16)) {
    try {
      moves.push(game.move({ from: move.slice(0,2), to: move.slice(2,4), promotion: move[4] }).san)
      arrows.push(move)
    } catch { break }
  }
  if (moves.length) return { depth, rank, label, cp, moves, arrows }
}

export function verdict(before, after, last) {
  if (!before || !after || !last || before.depth !== after.depth) return ''
  if (last.san === before.moves[0]) return '최선의 수'
  const loss = (before.cp - after.cp) * (last.color === 'w' ? 1 : -1)
  if (loss >= 200) return '큰 실수'
  if (loss >= 100) return '실수'
  if (loss >= 50) return '부정확'
  return '좋은 수'
}

export function analyze(fen, previous, depth, send) {
  const positions = [fen, previous].filter(Boolean)
  for (const position of positions) {
    checkSetup(position)
    for (const color of ['w', 'b']) {
      const pieces = new Chess(position).board().flat().filter(p => p?.color === color)
      if (pieces.length > 16 || pieces.filter(p => p.type === 'p').length > 8) throw Error('기물 수를 확인하세요.')
    }
  }
  const worker = new Worker(import.meta.env.BASE_URL + 'assets/stockfish/stockfish-19-lite-single.js')
  let phase = 0, before
  const lines = []
  const stop = () => { clearTimeout(timeout); worker.terminate() }
  const failed = () => { stop(); send({ error: '엔진을 실행할 수 없어요. 연결과 기물 배치를 확인한 뒤 다시 시도하세요.' }) }
  const timeout = setTimeout(failed, 120000)
  const command = text => worker.postMessage(text)
  function start() {
    command('position fen ' + positions[phase])
    command('go depth ' + depth)
  }
  worker.onerror = failed
  worker.onmessage = ({ data }) => {
    for (const text of String(data).split('\n')) {
      if (text.trim() === 'uciok') {
        command('setoption name MultiPV value 3')
        command('isready')
      } else if (text.trim() === 'readyok') start()
      else if (text.startsWith('info depth')) {
        const line = readInfo(text, positions[phase])
        if (!line) continue
        if (phase) {
          if (line.rank === 1) before = line
        } else {
          lines[line.rank - 1] = line
          send({ lines: [...lines] })
        }
      } else if (text.startsWith('bestmove')) {
        if (!phase && previous) {
          phase++
          send({ checking: true })
          start()
        } else {
          stop()
          send({ done: true, checking: false, before })
        }
      }
    }
  }
  command('uci')
  return stop
}
