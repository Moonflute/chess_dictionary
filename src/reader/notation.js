import { Chess, DEFAULT_POSITION } from 'chess.js'
import { boardAt, replayBoard, startingBoard } from './study.js'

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
const result = /^[!?\s]*(?:1\s*-\s*0|0\s*-\s*1|1\/2\s*-\s*1\/2|½\s*-\s*½)(?!\d)/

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
    const end=match.index+raw.length
    const finished=result.test(text.slice(end,end+32))
    current.tokens.push({ id:match.index,end,moveStart:end-move.length,san,ply,numbered,black,finished })
    if (finished) current=null
  }
  return lines.filter(({ tokens,fork })=>tokens.length>fork &&
    (manual || tokens.length>1 || tokens[0].numbered))
}

export function startingPoints(board, saved, continuation) {
  const result = continuation ? [continuation] : []
  function add(label, line) {
    const fen = replayBoard(line).fen()
    if (!result.some(p=>p.fen===fen)) result.push({ label, fen, line })
  }
  if (!board.diagram) add('현재 위치',board)
  saved.forEach(({ fen,orientation,diagram },i)=>{
    if (fen && !diagram) add('저장한 '+(i+1)+'번 판',{ ...startingBoard,fen,orientation })
  })
  if (board.cursor) add('현재 기보 첫 위치',{ ...board, cursor:0 })
  if (board.diagram || board.fen!==DEFAULT_POSITION || board.cursor) add('기본 시작 배치',startingBoard)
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

// Alternatives share the exact printed prefix and the position *before*
// the choice. A run like "5.c3, 5.Nc3, 5.Nd2" is not three consecutive moves.
export function moveChoices(lines,index,step) {
  const active=lines[index]
  for (const at of [step,step-1]) {
    const token=active.tokens[at]
    if (!token || at>=active.moves.length || (!at && token.ply==null)) continue
    const choices=new Map()
    lines.forEach((line,i)=>{
      if (at>=line.moves.length || line.tokens[at].ply!==token.ply) return
      if (!at && token.ply===0 && (line.moves.length>1 || active.moves.length>1)) return
      if (at && line.tokens[at-1].id!==active.tokens[at-1].id) return
      const san=line.moves[at]
      if (!choices.has(san) || i===index) choices.set(san,{ index:i, san, step:at+1 })
    })
    if (choices.size>1) return [...choices.values()]
  }
  return []
}

function mainLine(lines,index) {
  const first=lines[index].tokens[0]
  while (index>0) {
    const prior=lines[index-1].tokens
    if (prior.at(-1).finished || (prior[0].id!==first.id && (!first.ply || prior[0].ply!==first.ply))) break
    index--
  }
  return lines[index]
}

// A new page has its own PDF offsets. Carry only the verified chess line
// into the new starting point so the links still address the correct page.
export function continuationPoint(previous,lines) {
  const first=lines[0]?.tokens[0]
  if (!first?.ply) return null
  const { point,lines:before,index }=previous
  const selected=before[index]
  // Commentary often finishes with several alternatives to the last move.
  // Prefer the main line in that game, never the last variation by accident.
  const main=mainLine(before,index)
  if (main.tokens.at(-1).finished) return null
  for (const line of new Set([main,selected])) {
    const last=line.tokens.at(-1)
    if (line.error || !line.moves.length || last.finished || last.ply!==first.ply-1) continue
    const continued=keepPreview({ point,lines:[line],index:0,step:line.moves.length })
    const game=replayBoard(continued)
    const fen=game.fen()
    if (first.black!==(game.turn()==='b')) continue
    try {
      const move=game.move(first.san,{ strict:true })
      if (first.san.endsWith('+') && !game.inCheck()) continue
      if (first.san.endsWith('#') && !move.san.endsWith('#')) continue
    } catch { continue }
    return { label:'이전 쪽에서 계속',fen,line:{ ...continued,orientation:point.line.orientation },continued:true }
  }
  return null
}

// A reader may open a book halfway through a game. Look back only through
// consecutive numbered main lines, within the small page-text cache. Require
// a known FEN at the same ply before replaying anything automatically.
export function pageContext(book,cache,page,lines,depth=0) {
  const ply=lines[0]?.tokens[0].ply
  if (!ply || page<2 || depth>=6) return {}
  const previous=cache.find(item=>item.page===page-1)
  if (!previous) return { missing:page-1 }
  if (!previous.lines.length) return {}
  const root=mainLine(previous.lines,previous.lines.length-1)
  if (root.tokens.at(-1).ply!==ply-1 || root.tokens.at(-1).finished) return {}
  // Background prefetch only checks numbering. Replay the moves on demand,
  // not on every change to the PDF scroll position.
  if (!book) return pageContext(null,cache,page-1,[root],depth+1)
  const link=point=>continuationPoint({ point,lines:playable([root],point.fen),index:0 },lines)
  for (const point of startingPoints(boardAt(book,page-1),[])) {
    const parts=point.fen.split(' ')
    if (root.tokens[0].ply!==2*(Number(parts[5])-1)+Number(parts[1]==='b')) continue
    const joined=link(point)
    if (joined) return { point:joined }
  }
  const prior=pageContext(book,cache,page-1,[root],depth+1)
  return prior.point ? { point:link(prior.point) } : prior
}

// Pause before the page load. Keep a bounded back stack in memory, never in
// Drive. A page jump or closing the preview leaves the study boards untouched.
export function turnPreview(preview,page) {
  if (!preview) return null
  const { trail=[], ...current }=preview
  if (trail.at(-1)?.page===page) return { ...trail.at(-1),trail:trail.slice(0,-1) }
  if (current.pending || page!==current.page+1) return null
  current.running=false
  return { ...current,page,pending:true,trail:[...trail.slice(-7),current] }
}

export function followPage(pending,lines) {
  const { page,trail }=pending
  if (!lines.length) return { ...pending,pending:false,carried:true }
  const point=continuationPoint(pending,lines)
  if (!point) return null
  const next=previewAt(point,lines,lines[0].tokens[0].id)
  if (!next) return null
  const step=moveChoices(next.lines,next.index,0).length ? 0 : next.step
  return { ...next,page,step,trail }
}
