import { Chess, DEFAULT_POSITION } from 'chess.js'
import { replayBoard, startingBoard } from './study.js'

// Keep offsets in the original page string. Each replacement is one UTF-16
// code unit so the same token can be linked back to its printed location.
const glyphs = '♔♕♖♗♘♙♚♛♜♝♞♟'
function normalize(text) {
  return text.replace(/[０-９Ａ-Ｚａ-ｚ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
    .replace(/[♔-♟]/g,c=>'KQRBN KQRBN '[glyphs.indexOf(c)])
    .replace(/[×✕]/g,'x').replace(/[–—−‑]/g,'-').replace(/[．。]/g,'.')
    .replace(/[（【［]/g,'(').replace(/[）】］]/g,')').replace(/[\u00ad\u200b]|\ufe0f/g,' ')
}

// SAN with optional move numbers, black ellipses, castling and promotions.
const token = /[()[\]]|(?<![A-Za-z0-9])(?:(\d{1,4})\s*(\.\s*\.\s*\.|…|\.)\s*|(\.\.\.|…)\s*)?((?:[O0]-[O0](?:-[O0])?|(?:[KQRBN][ \t]*)?(?:[a-h][1-8]?|[1-8])?[x-]?[a-h][1-8](?:=?[QRBN])?)[+#]?)(?![A-Za-z0-9])/g

export function parseNotation(source, manual = false) {
  const text = normalize(source.slice(0,60000))
  const lines = [], stack = []
  let current = null
  for (const match of text.matchAll(token)) {
    if (lines.length>=64) break
    const [raw,number,dots,ellipsis,move] = match
    if (!move) {
      if (raw==='(' || raw==='[') {
        stack.push(current)
        current = null
      } else if (stack.length) current = stack.pop()
      continue
    }
    const black = !!ellipsis || (!!dots && dots!=='.')
    const numbered = !!number || !!ellipsis
    let ply = number ? (Number(number)-1)*2+Number(black) : null
    const parent = stack.at(-1)
    const previous = current?.tokens.at(-1)
    const gap = previous ? text.slice(previous.end,match.index) : ''
    // Ignore isolated square names in explanations between numbered moves.
    const prose = /[^\s!?,+:;·=±∞—–-]/.test(gap.replace(/\([^()]*\)/g,''))
    if (prose && !numbered && previous?.ply!=null) continue
    if (previous && ((prose && previous.ply==null) ||
        (ply!=null && previous.ply!=null && ply!==previous.ply+1))) {
      const start = ply==null ? -1 : current.tokens.findIndex(t=>t.ply===ply)
      current = start>0 ? { tokens:current.tokens.slice(0,start), fork:start } : null
      if (current) lines.push(current)
    }
    if (!current) {
      let prefix = []
      if (parent?.tokens.length) {
        const limit = parent.tokens.length
        const anchor = ply==null ? -1 : parent.tokens.findIndex(t=>t.ply===ply)
        const count = anchor>=0 ? anchor : ply!=null && parent.tokens.at(-1).ply+1===ply ? limit : limit-1
        prefix = parent.tokens.slice(0,count)
      }
      current = { tokens:prefix, fork:prefix.length }
      lines.push(current)
    }
    if (current.tokens.length>=300) break
    const last = current.tokens.at(-1)
    if (ply==null && last?.ply!=null) ply = last.ply+1
    const san = move.replace(/\s/g,'').replace(/0/g,'O').replace(/([18])([QRBN])(?=[+#]?$)/,'$1=$2')
    current.tokens.push({ id:match.index, end:match.index+raw.length,
      moveStart:match.index+raw.length-move.length, san, ply, numbered, black:!!black })
  }
  return lines.filter(({ tokens,fork })=>tokens.length>fork &&
    (manual || tokens.length>1 || tokens[0].numbered))
}

export function startingPoints(board, saved) {
  const result = []
  function add(label, line) {
    const fen = replayBoard(line).fen()
    if (!result.some(p=>p.fen===fen)) result.push({ label, fen, line })
  }
  add('현재 위치',board)
  saved.forEach(({ fen,orientation },i)=>{
    if (fen) add('저장한 '+(i+1)+'번 판',{ ...startingBoard,fen,orientation })
  })
  if (board.cursor) add('현재 기보 첫 위치',{ ...board, cursor:0 })
  if (board.fen!==DEFAULT_POSITION || board.cursor) add('기본 시작 배치',startingBoard)
  return result
}

// Stop before the first illegal move. Never silently switch sides, grant
// castling rights or drop a move in the middle of a continuation.
export function playable(lines, fen) {
  return lines.map(({ tokens,fork })=>{
    const game = new Chess(fen)
    const moves = []
    let error
    for (const t of tokens) {
      if (t.numbered && t.black !== (game.turn()==='b')) {
        error = t.san + ' · ' + (t.black ? '흑' : '백') + ' 차례를 확인하세요.'
        break
      }
      try {
        const move = game.move(t.san,{ strict:true })
        moves.push(move.san)
      } catch {
        error = t.san + ' · 이 위치에서 둘 수 없는 수예요.'
        break
      }
    }
    return { tokens, fork, moves, error }
  })
}

export function moveText(line, index) {
  const t = line.tokens[index]
  const prefix = t.ply==null ? '' : t.ply%2===0 ? (t.ply/2+1)+'. ' :
    (index===0 || index===line.fork) ? Math.ceil(t.ply/2)+'... ' : ''
  return prefix + (line.moves?.[index] || t.san)
}

export function previewAt(point, lines, id) {
  const valid = playable(lines,point.fen).filter(l=>l.moves.length>l.fork)
  const index = valid.findIndex(l=>l.tokens.slice(l.fork,l.moves.length).some(t=>t.id===id))
  if (index<0) return null
  return { point, lines:valid, index, step:valid[index].tokens.findIndex(t=>t.id===id)+1 }
}

export function keepPreview({ point, lines, index, step }) {
  const { fen,moves,cursor } = point.line
  return { fen, moves:[...moves.slice(0,cursor),...lines[index].moves], cursor:cursor+step }
}
