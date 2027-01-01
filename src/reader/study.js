import { Chess, DEFAULT_POSITION, SQUARES } from 'chess.js'
import { play, seek } from '../position.js'

export const startingBoard = { fen: DEFAULT_POSITION, moves: [], cursor: 0, orientation: 'white' }

const names = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' }
export function pieceName(symbol) {
  if (!symbol || symbol === '.') return '빈 칸'
  return (symbol === symbol.toUpperCase() ? '백 ' : '흑 ') + names[symbol.toLowerCase()]
}

// Lines are independent of the opening database. A book can start on Black's 37th move.
export function replayBoard({ fen, moves, cursor }) {
  const game = new Chess(fen)
  for (const san of moves.slice(0, cursor)) game.move(san, { strict: true })
  return game
}

export function numberedMove(fen, san, index) {
  const [, turn, , , , number] = fen.split(' ')
  const ply = index + Number(turn === 'b')
  const n = Number(number) + Math.floor(ply / 2)
  return (ply % 2 === 0 ? n + '. ' : index === 0 ? n + '... ' : '') + san
}

export function lineOf({ fen, moves, cursor, diagram }) {
  return { fen, moves, cursor, ...(diagram && { diagram:true }) }
}

// A repeated gesture toggles a mark, a different color replaces it.
// Clearing is scoped to this position, including the side to move.
export function editMarks(shapes, fen, move, color) {
  if (!move) return shapes.filter(s => s.fen !== fen)
  const same = s => s.fen === fen && s.move === move
  const next = shapes.filter(s => !same(s))
  if (!shapes.some(s => same(s) && s.color === color)) next.push({ fen, move, color })
  return next
}

// Keep full continuations, not just the prefix preceding a fork.
function switchLine(board, next) {
  const same = (a, b) => a.fen === b.fen && a.moves.join(' ') === b.moves.join(' ')
  const branches = (board.branches || []).filter(b => !same(b, next) && !same(b, board))
  if (!same(next, board) && (board.moves.length || board.fen !== DEFAULT_POSITION)) branches.unshift(lineOf(board))
  const result = { ...board, ...lineOf(next), branches }
  if (!next.diagram) delete result.diagram
  return result
}

export function moveBoard(board, action) {
  switch (action.type) {
    case 'play': {
      if (board.diagram) return board
      const next = { ...board, ...play(board, action.san) }
      return board.cursor < board.moves.length && board.moves[board.cursor] !== action.san
        ? switchLine(board, next) : next
    }
    case 'branch': return switchLine(board, action.line)
    case 'seek': return seek(board, action.cursor)
    case 'save': return { ...board, base: lineOf(board) }
    case 'note':
    case 'return': {
      const base = action.type === 'note' ? action.line : board.base
      if (!base) return board
      // Keep a trial available via redo when it still passes through the saved position.
      if (base.fen === board.fen && base.moves.slice(0, base.cursor).every((m, i) => board.moves[i] === m)) {
        return seek(board, base.cursor)
      }
      return switchLine(board, base)
    }
    case 'edit': return switchLine(board, { ...placement(action.fen), moves: [], cursor: 0 })
    case 'flip': return { ...board, orientation: board.orientation === 'white' ? 'black' : 'white' }
    default: return board
  }
}

export function piecesAt(fen) {
  const game = new Chess(fen)
  return Object.fromEntries(SQUARES.filter(s => game.get(s)).map(s => {
    const { color, type } = game.get(s)
    return [s, color === 'w' ? type.toUpperCase() : type]
  }))
}

export function setupFen(pieces, turn, rights) {
  const rows = Array.from({ length: 8 }, (_, i) => SQUARES.slice(i * 8, i * 8 + 8)
    .map(s => pieces[s] || '1').join('').replace(/1+/g, blanks => blanks.length))
  return rows.join('/') + ' ' + turn + ' ' + (rights || '-') + ' - 0 1'
}

// Read the printed squares directly. Chess.js cannot represent every illustration.
export function setupPieces(fen) {
  const cells = fen.split(' ')[0].replaceAll('/', '').replace(/[1-8]/g, n => '.'.repeat(Number(n)))
  const pieces = {}
  SQUARES.forEach((square, i) => {
    if (/[prnbqk]/i.test(cells[i] || '')) pieces[square] = cells[i]
  })
  return pieces
}

export function placePiece(pieces, square, symbol, from, allowDuplicates = false) {
  const next = { ...pieces }
  if (from) delete next[from]
  if (!allowDuplicates && (symbol === 'k' || symbol === 'K')) {
    for (const pos of Object.keys(next)) if (next[pos] === symbol) delete next[pos]
  }
  if (symbol) next[square] = symbol
  else delete next[square]
  return next
}

// A diagram still needs eight well-formed ranks and safe metadata for storage.
// Piece counts, whose king is attacked and other game rules don't apply to it.
export function validDiagramFen(fen) {
  if (typeof fen !== 'string' || fen.length>120) return false
  const [ranks,turn,rights,ep,half,full,...rest] = fen.split(' ')
  if (rest.length || !/^[wb]$/.test(turn) || !/^(?:-|K?Q?k?q?)$/.test(rights) || !rights ||
      !/^(?:-|[a-h][36])$/.test(ep) || !/^\d+$/.test(half) || !/^[1-9]\d*$/.test(full)) return false
  return setupFen(setupPieces(fen),turn,rights).split(' ')[0] === ranks
}

// Keep the ordinary game path for playable positions. Only the book reader
// accepts a structural diagram when chess rules cannot describe the picture.
export function placement(fen) {
  try { return { fen:checkSetup(fen) } }
  catch (error) {
    if (!validDiagramFen(fen)) throw error
    return { fen, diagram:true }
  }
}

export function checkSetup(fen) {
  let game
  try { game = new Chess(fen.trim()) }
  catch { throw Error('양쪽 킹을 하나씩 놓고 폰 위치와 FEN 형식을 확인하세요.') }
  const other = game.turn() === 'w' ? 'b' : 'w'
  const king = SQUARES.find(s => game.get(s)?.type === 'k' && game.get(s).color === other)
  if (game.isAttacked(king, game.turn())) throw Error('상대 킹이 이미 체크 상태입니다. 둘 차례와 배치를 확인하세요.')
  const pieces = piecesAt(game.fen())
  for (const color of ['w', 'b']) {
    const side = Object.values(pieces).filter(p => (p === p.toUpperCase()) === (color === 'w'))
    const count = symbol => side.filter(p => p.toLowerCase() === symbol).length
    const promoted = ['q','r','b','n'].reduce((n,p) => n + Math.max(0, count(p) - (p === 'q' ? 1 : 2)), 0)
    if (side.length > 16 || count('p') + promoted > 8) {
      throw Error((color === 'w' ? '백' : '흑') + ' 기물이 너무 많습니다. 폰과 승격 기물 수를 확인하세요.')
    }
  }
  for (const [flag, square] of Object.entries({ K: 'h1', Q: 'a1', k: 'h8', q: 'a8' })) {
    if (!game.fen().split(' ')[2].includes(flag)) continue
    const white = flag === flag.toUpperCase()
    if (pieces[square] !== (white ? 'R' : 'r') || pieces['e' + square[1]] !== (white ? 'K' : 'k')) {
      throw Error('캐슬링 권한과 킹·룩 위치를 확인하세요.')
    }
  }
  return game.fen()
}

export const valueOf = (book, key) => book.fields[key]?.value
export const locationOf = book => valueOf(book, 'current') || { page: 1, offset: 0 }
export const boardAt = (book, page) => valueOf(book, 'board:' + page) || startingBoard
export const titleOf = book => valueOf(book, 'title') || book.name
export const lastRead = book => book.fields.current?.at || 0

// Independent clocks keep a page turn on one device from overwriting a note on another.
export function patchFields(book, changes, now = Date.now()) {
  const fields = { ...book.fields }
  for (const [key, value] of Object.entries(changes)) {
    fields[key] = { value, at: Math.max(now, (fields[key]?.at || 0) + 1) }
  }
  return { ...book, fields }
}

export function mergeFields(local, incoming) {
  const fields = { ...local }
  for (const [key, entry] of Object.entries(incoming)) {
    const prev = fields[key]
    if (!prev || entry.at > prev.at ||
        (entry.at === prev.at && JSON.stringify(entry.value) > JSON.stringify(prev.value))) fields[key] = entry
  }
  return fields
}

export function pageChange(book, page, offset = 0) {
  const changes = { current: { page, offset } }
  const prev = locationOf(book).page
  // A new page continues the variation. Returning to a studied page restores its own line.
  if (prev !== page && valueOf(book, 'boardEnabled') !== false && !valueOf(book, 'board:' + page)) {
    changes['board:' + page] = boardAt(book, prev)
  }
  return changes
}

export function entriesFor(book) {
  const pages = new Map()
  for (const [key, { value }] of Object.entries(book.fields)) {
    const [type, number] = key.split(':')
    const page = Number(number)
    if (!page || !value || !['note','board','memo','mark','ink','quiz'].includes(type) ||
      (type === 'board' && !value.moves.length && !value.base && !value.branches?.length && !value.shapes?.length && value.fen === DEFAULT_POSITION)) continue
    const row = pages.get(page) || { page, notes: [] }
    if (type === 'note') row.notes.push(value)
    else if (type === 'ink' || type === 'quiz') row[type] = (row[type] || 0) + 1
    else row[type] = value
    pages.set(page, row)
  }
  return [...pages.values()].sort((a, b) => a.page - b.page)
}
