import { Chess, DEFAULT_POSITION, SQUARES } from 'chess.js'
import { candidates, displayName } from '../library.js'
import { moveLabel, positionKey, replay } from '../position.js'

export const names = { p: '폰', r: '룩', n: '나이트', b: '비숍', q: '퀸', k: '킹' }

export const landscapes = {
  grove: '반딧불 숲', rain: '비 내리는 성', snow: '눈 덮인 산맥',
  hearth: '모닥불과 원목', deep: '바닷속 유적', orbit: '별의 바다',
  florence: '피렌체의 저녁', palace: '노을빛 왕궁', moor: '안개 낀 고원',
}

export function coords(square) {
  return [square.charCodeAt(0) - 100.5, 4.5 - Number(square[1])]
}

export function loadScore(text) {
  if (!text.trim() || text.length > 64000) throw Error('한 대국의 PGN을 64,000자 이내로 입력하세요.')
  const game = new Chess()
  try { game.loadPgn(text.trim()) }
  catch { throw Error('기보를 읽지 못했습니다. PGN의 수순과 표기를 확인하세요.') }
  const headers = game.getHeaders()
  const history = game.history({ verbose: true })
  if (history.length && history[0].before !== DEFAULT_POSITION) throw Error('기본 시작 배치에서 출발하는 기보만 지원합니다.')
  const moves = history.map(m => m.san)
  if (!moves.length || moves.length > 800) throw Error('기보에는 1~800개의 착수 기록이 필요합니다.')
  const title = [headers.White, headers.Black].filter(name => name && name !== '?').join(' · ')
  return { moves, cursor: 0, title: title || '불러온 PGN', result: headers.Result }
}

export function describe(data, game, move, cursor) {
  const key = positionKey(game.fen())
  const opening = data.openings[data.positions[key]?.index]
  return {
    name: !cursor ? '시작 위치' : opening ? displayName(opening) : moveLabel(move.san, cursor - 1),
    label: cursor ? moveLabel(move.san, cursor - 1) : '시작',
    pieces: game.board().flat().filter(Boolean),
    turn: game.turn(),
    mate: game.isCheckmate(),
    check: game.isCheck(),
    draw: game.isStalemate() || game.isInsufficientMaterial(),
    fen: game.fen(),
    move,
  }
}

// The backdrop depends on the position, so transposed paths meet in the same world.
export function destination(data, key) {
  const name = data.openings[data.positions[key]?.index]?.name || ''
  const cities = { 'Italian Game': 'florence', 'Ruy Lopez': 'palace', 'Scotch Game': 'moor',
    "King's Pawn Game": 'hearth', "Queen's Pawn Game": 'rain', 'Zukertort Opening': 'orbit',
    'Sicilian Defense': 'deep', 'French Defense': 'rain', 'Scandinavian Defense': 'snow' }
  const hash = [...key].reduce((v, c) => (v * 31 + c.charCodeAt(0)) >>> 0, 0)
  return cities[name.split(':')[0]] || Object.keys(landscapes)[hash % 6]
}

export function portals(data, game) {
  const entry = data.positions[positionKey(game.fen())]
  return candidates(data, game).map(choice => {
    const key = entry.next[choice.uci].target
    return { ...choice, key, theme: destination(data, key) }
  })
}

// Use chess.js attack semantics, including defended pieces, blocked rays and pinned attackers.
export function attacks(game, color, only) {
  const squares = []
  const ends = new Map()
  for (const to of SQUARES) {
    const froms = game.attackers(to, color).filter(from => !only || only === from)
    if (!froms.length) continue
    squares.push(to)
    for (const from of froms) {
      if (game.get(from).type === 'n') continue
      const [x, z] = coords(from)
      const [u, v] = coords(to)
      const key = from + ':' + Math.sign(u - x) + ':' + Math.sign(v - z)
      const length = Math.hypot(u - x, v - z)
      if (!ends.has(key) || ends.get(key).length < length) ends.set(key, { from, to, length })
    }
  }
  return { squares, rays: [...ends.values()] }
}

export function animation(move) {
  const rank = move.from[1]
  const captured = move.isEnPassant() ? move.to[0] + rank : move.captured ? move.to : null
  const rook = move.isKingsideCastle() ? ['h' + rank, 'f' + rank]
    : move.isQueensideCastle() ? ['a' + rank, 'd' + rank] : null
  return { captured, rook }
}

export function credits(moves) {
  const counts = {}
  let captures = 0
  let checks = 0
  for (const move of moves) {
    const label = (move.color === 'w' ? '백 ' : '흑 ') + names[move.piece]
    counts[label] = (counts[label] || 0) + 1
    if (move.captured) captures++
    if (/[+#]$/.test(move.san)) checks++
  }
  const [piece, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] || []
  return { piece, count, captures, checks }
}

export function timeline(moves) {
  return replay(moves).history({ verbose: true })
}
