import { scanLine } from './scannedMoves.js'
import { Chess } from 'chess.js'
import { checkSetup } from '../reader/study.js'
import { parseNotation } from '../reader/notation.js'

export function canonicalMoves(fen, input) {
  const game = new Chess(checkSetup(fen))
  const words = input.replace(/\d+\.(?:\.\.)?/g,' ').trim().split(/\s+/)
  if (!words[0] || words.length > 80) throw Error('정답 수순을 1~80개 입력하세요.')
  return words.map(word => {
    try { return game.move(word).san }
    catch { throw Error('둘 수 없는 수가 있어요. ' + word) }
  })
}

function answers(text) {
  for (let i=0; i<8 && /\([^()]*\)/.test(text); i++) text = text.replace(/\([^()]*\)/g,' ')
  const cleaned = text.replace(/\[[^\]]*\]/g, ' ').replace(/\([^()]*\)/g, ' ')
    .replace(/(\d+\.)(\s*\.\s*\.)/g,'$1..').replace(/([+#])(?=[KQRBN])/g,'$1 ')
  const line = parseNotation(cleaned,true).find(l => l.tokens[0].numbered)
  if (!line || cleaned[line.tokens[0].end] === '?') return []
  return line.tokens
}

// In some miniature games the solution begins with the entire opening.
// Never grade moves from the initial position against a later diagram.
function fromGame(tokens, position) {
  const game = new Chess()
  for (const [i,t] of tokens.entries()) {
    if (game.fen().split(' ')[0] === position) return tokens.slice(i)
    try { game.move(t.san, { strict: true }) } catch { break }
  }
  return []
}

export function gradeRow(row) {
  const { page, slot, number, answerPage, topic, level, position } = row
  const excerpt = row.excerpt || ''
  const after = topic === '미니어처 게임' && excerpt.split(/\(\s*D[i -]*a[g -]*r[a -]*m\s*\)/i)[1]
  let tokens = answers(after || row.line || excerpt)
  if (topic === '미니어처 게임' && !after) tokens = fromGame(tokens,position)
  const first = tokens[0]
  const turn = row.turn || (first?.black ? 'b' : 'w')
  const move = Math.floor((first?.ply || 0)/2)+1
  const castle = first?.san.match(/^O-O(-O)?/)
  const side = castle?.[1] ? 'Q' : 'K'
  const rights = castle ? turn === 'w' ? side : side.toLowerCase() : '-'
  const fen = row.fixedFen || (position || '8/8/8/8/8/8/8/8')+' '+turn+' '+rights+' - 0 '+move
  const moves = []
  let review = row.issue || ''
  try {
    const game = new Chess(checkSetup(fen))
    if (row.kind === 'scan') {
      moves.push(...scanLine(game,excerpt))
      if (row.uncertain || !moves.at(-1)?.endsWith('#') || !excerpt.includes('#')) review ||= '스캔 결과 확인'
    } else if (!first) review ||= '정답 수순 확인'
    else if (first.black !== (turn==='b')) review ||= '둘 차례 확인'
    else {
      for (const t of tokens.slice(0,80)) {
        try {
          const san = game.move(t.san, { strict: true }).san
          if (t.san.endsWith('#') && !san.endsWith('#')) review ||= '메이트 확인'
          moves.push(san)
          if (san.endsWith('#')) break
        } catch {
          review ||= '정답 수순 확인'
          break
        }
      }
    }
  } catch { review = '기물 배치 확인' }
  if (row.kind === 'image') review ||= '스캔 결과 확인'
  if (!moves.length) review ||= '정답 수순 확인'
  return { page, slot, number, answerPage, topic, level, fen, moves, excerpt, review,
    ...(row.clip && { clip:row.clip }), ...(row.box && { box:row.box }) }
}

export function problemStep(row, cursor, san) {
  if (row.review || cursor < 0 || cursor >= row.moves.length || cursor % 2) return null
  if (row.moves[cursor] !== san) return { cursor, result:'wrong' }
  const next = Math.min(row.moves.length, cursor + 2)
  return { cursor: next, result: next === row.moves.length ? 'right' : '' }
}
