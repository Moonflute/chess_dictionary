import { moveKey, notation, positionKey, replay } from './position.js'

const families = {
  "King's Pawn Game": '킹스 폰 오프닝',
  "Queen's Pawn Game": '퀸스 폰 오프닝',
  "King's Knight Opening": '킹스 나이트 오프닝',
  "Queen's Gambit": '퀸스 갬빗',
  "Queen's Gambit Declined": '퀸스 갬빗 거절',
  "Queen's Gambit Accepted": '퀸스 갬빗 수락',
  "King's Gambit": '킹스 갬빗',
  "King's Indian Defense": '킹스 인디언 디펜스',
  "Nimzo-Indian Defense": '님조 인디언 디펜스',
  'Indian Defense': '인디언 디펜스',
  'Zukertort Opening': '주커토트 오프닝',
  'English Opening': '잉글리시 오프닝',
  'Réti Opening': '레티 오프닝',
  'Bird Opening': '버드 오프닝',
  'Italian Game': '이탈리안 게임',
  'Ruy Lopez': '루이 로페즈',
  'Scotch Game': '스카치 게임',
  'Sicilian Defense': '시실리안 디펜스',
  'Caro-Kann Defense': '카로칸 디펜스',
  'French Defense': '프렌치 디펜스',
  'Scandinavian Defense': '스칸디나비안 디펜스',
  'Alekhine Defense': '알레힌 디펜스',
  'Slav Defense': '슬라브 디펜스',
  'Dutch Defense': '더치 디펜스',
  'Modern Defense': '모던 디펜스',
  'Pirc Defense': '피르츠 디펜스',
  'Vienna Game': '비엔나 게임',
  'Four Knights Game': '포 나이츠 게임',
  'Three Knights Opening': '스리 나이츠 오프닝',
  'London System': '런던 시스템',
  'Ponziani Opening': '폰치아니 오프닝',
  'Philidor Defense': '필리도어 디펜스',
  "Petrov's Defense": '페트로프 디펜스',
  "King's Indian Attack": '킹스 인디언 어택',
  'Catalan Opening': '카탈란 오프닝',
  'Danish Gambit': '대니시 갬빗',
  'Rapport-Jobava System': '요바바 런던',
  'Benoni Defense': '베노니 디펜스',
  'Benko Gambit': '벤코 갬빗',
  'Budapest Gambit': '부다페스트 갬빗',
  'Tarrasch Defense': '타라시 디펜스',
  'Semi-Slav Defense': '세미슬라브 디펜스',
}

const variants = {
  'Normal Variation': '기본형', 'Normal': '기본형', 'Giuoco Piano': '주오코 피아노',
  'Hungarian Defense': '헝가리 디펜스', 'Two Knights Defense': '투 나이츠 디펜스',
  'Morphy Defense': '모피 디펜스', 'Berlin Defense': '베를린 디펜스',
  'Classical Variation': '클래시컬 변형', 'Exchange Variation': '교환 변형',
  'Mieses Variation': '미제스 변형', 'Giuoco Pianissimo': '피아니시모',
  'London System': '런던 시스템', 'Najdorf Variation': '나이도프 변형',
  'Dragon Variation': '드래곤 변형', 'Advanced Variation': '전진 변형',
  'Evans Gambit': '에반스 갬빗', 'Jerome Gambit': '제롬 갬빗', 'Knight Attack': '나이트 어택',
  'Anti-Fried Liver Defense': '안티 프라이드 리버 디펜스', 'Paris Defense': '파리 디펜스',
  'Rousseau Gambit': '루소 갬빗', 'Blackburne-Kostić Gambit': '블랙번 코스티치 갬빗',
  'Rosentreter Gambit': '로젠트레터 갬빗', 'Italian Variation': '이탈리안 변형',
  'Open Variation': '오픈 변형', "Modern Bishop's Opening": '모던 비숍 오프닝',
  'Alapin Variation': '알라핀 변형', 'Closed': '클로즈드', 'Smith-Morra Gambit': '스미스 모라 갬빗',
  'Bowdler Attack': '보들러 어택', 'Steinitz Defense': '슈타이니츠 디펜스',
  'Polerio Defense': '폴레리오 디펜스',
  'Accelerated Dragon': '가속 드래곤', 'Hyperaccelerated Dragon': '하이퍼 가속 드래곤',
  'Maróczy Bind': '마로치 바인드', 'Scheveningen Variation': '스헤베닝언 변형',
  'Kan Variation': '칸 변형', 'Taimanov Variation': '타이마노프 변형',
  'Moscow Variation': '모스크바 변형', 'Rossolimo Variation': '로솔리모 변형',
  'Kalashnikov Variation': '칼라시니코프 변형', 'Grand Prix Attack': '그랑프리 어택',
  'Delayed Alapin Variation': '지연 알라핀', 'Poisoned Pawn Variation': '독 묻은 폰',
  'Sveshnikov Variation': '스베시니코프 변형', 'Levenfish Variation': '레벤피시 변형',
  'Richter-Rauzer Variation': '리히터 라우저 변형', 'Keres Attack': '케레스 어택',
  'Scotch Variation': '스카치형', 'Vienna Gambit': '비엔나 갬빗',
  'Rubinstein Variation': '루빈스타인 변형', 'Tartakower Variation': '타르타코워 변형',
  'Portuguese Gambit': '포르투기즈 갬빗', 'Albin Countergambit': '알빈 카운터갬빗',
  'Budapest Gambit': '부다페스트 갬빗', 'Austrian Attack': '오스트리안 어택',
  'Modern Variation': '모던 변형', 'Two Knights Attack': '투 나이츠 어택',
  'Open': '오픈 디펜스', 'Closed Defense': '클로즈드 디펜스',
  'Breyer Defense': '브레이어 디펜스', 'Berlin Wall': '베를린 엔드게임',
  'Classical Defense': '클래시컬 디펜스', 'Exchange': '교환 변형',
  'Gligoric Variation': '글리고리치 변형', 'Alapin Gambit': '알라핀 갬빗',
  'Scotch Gambit': '스카치 갬빗', 'Göring Gambit': '괴링 갬빗',
  'Intermezzo Variation': '중간 수 변형', 'Main Line': '주요 수순',
}

export function displayName(item) {
  if (item.title) return item.title + ' · ' + item.variation
  const [family, variant] = item.name.split(': ')
  if (!families[family]) return item.name
  const sub = variant?.split(', ').map(s => variants[s] || s).join(', ')
  return [families[family], sub].filter(Boolean).join(' · ')
}

function clean(value) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC').replace(/[^a-z0-9가-힣]/g, '')
}

export function searchIndex(data) {
  return [...data.lessons, ...data.openings].map(item => {
    const title = displayName(item)
    const aliases = item.name.startsWith('Ruy Lopez') ? '스페인 오프닝 스페니시 Spanish Game 루이 로페스' : ''
    const terms = [title, item.name, item.eco, aliases, item.moves.join(' '), notation(item.moves)]
    return { item, terms: terms.map(clean) }
  })
}

export function search(index, query) {
  const key = clean(query)
  if (!key) return index.map(row => row.item)
  if (/^[a-e]\d{2}$/.test(key)) return index.filter(row => clean(row.item.eco) === key).map(row => row.item)
  const matches = []
  for (const { item, terms } of index) {
    if (!terms.some(t => t.includes(key))) continue
    const rank = terms.includes(key) ? 0 : terms.some(t => t.startsWith(key)) ? 1 : 2
    matches.push({ item, rank })
  }
  return matches.sort((a, b) => a.rank - b.rank || Number(!!b.item.id) - Number(!!a.item.id)
    || a.item.moves.length - b.item.moves.length).map(m => m.item)
}

// Some teaching families span more than one heading in the Lichess opening book.
export function guideOpenings(openings, guide) {
  return openings.filter(({ name, moves }) => {
    const family = name.split(':')[0]
    if (family === guide.name) return true
    switch (guide.id) {
      case 'queens-gambit':
        return /^(Queen's Gambit (Accepted|Declined)|Slav Defense|Semi-Slav Defense|Tarrasch Defense)/.test(family)
      case 'london': return /London System|Jobava/.test(name)
      case 'danish': return family.startsWith('Danish Gambit ')
      case 'benoni':
      case 'budapest': return guide.root.every((move, i) => moves[i] === move)
      default: return false
    }
  })
}

export function sicilianBranch({ moves }) {
  if (moves[2] === 'Nf3') {
    return ['d6', 'Nc6', 'e6'].includes(moves[3]) ? '2.Nf3 ' + moves[3] : '2.Nf3 기타'
  }
  return ['Nc3', 'c3', 'd4', 'Bc4'].includes(moves[2]) ? '2.' + moves[2] : '기타'
}

// An editorial order for learning, independent of game frequency and engine scores.
const priorities = {
  '': 'e4 d4 Nf3 c4',
  'e4': 'e5 c5 e6 c6 d5 d6',
  'd4': 'd5 Nf6 e6 f5',
  'e4 e5': 'Nf3 Nc3 f4 Bc4',
  'e4 e5 Nf3': 'Nc6 Nf6 d6',
  'e4 e5 Nf3 Nc6': 'Bc4 Bb5 d4 Nc3',
  'e4 e5 Nf3 Nc6 Bc4': 'Bc5 Nf6 Be7 d6',
  'e4 e5 Nf3 Nc6 Bb5': 'a6 Nf6 d6 f5',
  'e4 e5 Nf3 Nc6 d4': 'exd4',
  'e4 e5 Nf3 Nc6 d4 exd4': 'Nxd4',
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4': 'Bc5 Nf6',
  'd4 d5': 'c4 Nf3 Bf4',
  'd4 Nf6': 'c4 Nf3 Bf4',
}

const orders = new Map(Object.entries(priorities).map(([path, sans]) =>
  [positionKey(replay(path ? path.split(' ') : []).fen()), sans.split(' ')]))

const shortNotes = {
  'e4': '중앙의 d5와 f5를 통제하고 비숍과 퀸의 길을 엽니다.',
  'd4': '퀸이 지키는 폰으로 중앙을 차지하고 c4 전진을 준비합니다.',
  'Nf3': '나이트로 e5와 d4를 지키며 중앙 폰의 전진을 늦춥니다.',
  'c4': '퀸사이드 폰으로 d5를 통제하며 중앙에 압박을 줍니다.',
  'e4 e5': 'e4에 대칭으로 맞서며 d4와 f4를 통제합니다.',
  'e4 c5': 'c폰으로 백의 d4 전진에 맞서 비대칭 구조를 만듭니다.',
  'e4 e6': '다음 수에 d5로 백의 e4 폰에 도전할 준비를 합니다.',
  'e4 c6': 'd5 전진을 준비하면서 c8 비숍의 대각선을 열어 둡니다.',
  'd4 Nf6': '백의 e4 전진을 견제하고 중앙 폰의 배치를 유보합니다.',
  'e4 e5 Nf3 Nc6 d4': 'e5 폰을 공격해 중앙을 일찍 엽니다.',
  'e4 e5 Nf3 Nc6 Bb5': 'e5 폰을 방어하는 c6 나이트를 비숍으로 공격합니다.',
  'e4 e5 Nf3 Nc6 Bc4': '비숍을 f7로 겨누며 킹사이드 캐슬링을 준비합니다.',
}

export function lookup(data, history) {
  let lastNamed
  let note
  for (const move of history) {
    const entry = data.positions[positionKey(move.after)]
    if (entry?.index != null) lastNamed = data.openings[entry.index]
    const key = positionKey(move.before)
    note = data.guidance[key]?.[moveKey(move)] || data.positions[key]?.next[moveKey(move)]?.note
  }
  const path = history.map(move => move.san).join(' ')
  return { lastNamed, note: exceptions[path] || data.notes[path] || note }
}

const exceptions = {
  'e4 e5 Nf3 Nc6 Bc4 Bc5 Ng5': '주의! d8 퀸의 대각선이 열려 있어 흑이 Qxg5로 나이트를 잡습니다. 3...Nf6와의 차이를 살펴보세요.',
  'e4 e5 Nf3 Nc6 Bc4 Be7 Ng5': '퀸의 길은 막혔지만 e7의 비숍이 Bxg5로 나이트를 직접 잡습니다.',
  'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 Nxe5': '흑은 Qd4로 나이트와 e4 폰을 동시에 노립니다. 백이 폰 하나를 그대로 지킬 수 있는 상황은 아닙니다.',
}

export function rapidStats(data, game, band = 'all') {
  const sample = data.rapid.positions[positionKey(game.fen())]
  if (!sample) return null
  let total = 0
  const results = {}
  for (const [uci, counts] of Object.entries(sample)) {
    const wdl = [0, 0, 0]
    for (let i = 0; i < counts.length; i++) {
      if (band === 'all' || Number(band) === Math.floor(i / 3)) wdl[i % 3] += counts[i]
    }
    const games = wdl[0] + wdl[1] + wdl[2]
    total += games
    if (games) results[uci] = { games, wdl: games >= 50 ? wdl : null }
  }
  return total >= 200 ? { total, results } : null
}

export function candidates(data, game, sample = null) {
  const key = positionKey(game.fen())
  const current = data.positions[key]
  const history = game.history()
  const played = history.join(' ')
  const routes = data.guides.flatMap(g => g.lines).filter(l =>
    l.section === 'routes' && l.moves.length > history.length && history.every((san, i) => l.moves[i] === san))
  const guidance = data.guidance[key] || {}
  const preferred = orders.get(key)
  const legal = sample ? new Map(game.moves({ verbose: true }).map(m => [moveKey(m), m])) : null
  const choices = Object.keys(sample?.results || current?.next || {}).map(uci => {
    const edge = current?.next[uci]
    const move = edge || legal.get(uci)
    const target = data.positions[edge?.target ?? positionKey(move.after)]
    const opening = data.openings[target?.index]
    const path = (played + ' ' + move.san).trim()
    const continuations = routes.filter(l => l.moves[history.length] === move.san)
    const course = continuations[0]
    const order = preferred ? preferred.indexOf(move.san) : Object.keys(guidance).indexOf(uci)
    const note = exceptions[path] || shortNotes[path] || guidance[uci] || data.notes[path] || edge?.note
    return {
      uci, san: move.san, opening, course,
      title: opening ? displayName(opening) : continuations.length === 1 && history.length + 1 >= course.rootPly
        ? course.variation : (!edge ? '사전 밖의 수' : ''),
      note, stats: sample?.results[uci],
      order: order >= 0 ? order : course ? 20 : note ? 30 : 40,
    }
  })
  return choices.sort((a, b) => {
    if (sample) return b.stats.games - a.stats.games
    // Keep the editorial ordering within a course, even when more replies receive notes.
    if (!preferred && !!a.course !== !!b.course) return a.course ? -1 : 1
    return a.order - b.order
  })
}

// A chapter for this line takes precedence over the same recording's general link.
export function videosFor(videos, family, line) {
  const specific = line ? videos.filter(v => v.line === line) : []
  const chapters = new Set(specific.map(v => v.videoId))
  return [
    ...specific,
    ...videos.filter(v => v.family === family && !chapters.has(v.videoId)),
  ]
}

// Use only positions actually visited, not the first suggested continuation.
export function videoLine(guide, history) {
  for (let i = history.length - 1; i >= 0; i--) {
    const key = positionKey(history[i].after)
    const line = guide.lines.find(l => l.videoPosition === key)
    if (line) return line
  }
}

export function studyGame(guide, item) {
  if (item.section !== 'routes') return null
  const games = guide.lines.filter(l => l.match)
  const direct = games.find(l => l.follows === item.id)
  if (direct) return { game: direct, ply: direct.shared ?? item.moves.length }
  // A chapter may lead to two different plans, e.g. 5.Nc3 or 5.c4 in the Accelerated Dragon.
  if (item.start <= item.rootPly) return null
  let best = null
  for (const game of games) {
    let ply = 0
    while (ply < item.moves.length && item.moves[ply] === game.moves[ply]) ply++
    if (ply >= item.start && ply > (best?.ply ?? 0)) best = { game, ply }
  }
  return best
}

export function guideMatch(guides, history) {
  const path = history.map(m => m.san).join(' ')
  // A wider opening (e.g. Petrov) may lead into a more specific one (Four Knights).
  let guide, longest = 0
  for (const g of guides) {
    for (const root of [g.root.join(' '), ...(g.alternateRoots ?? [])]) {
      if (root.length > longest && (path + ' ').startsWith(root + ' ')) {
        guide = g
        longest = root.length
      }
    }
  }
  if (!guide) return null
  // If a player branches off, return to the last shared position of their actual move order.
  let item = guide.lines[0]
  let cursor = 0
  for (const line of guide.lines) {
    let common = 0
    while (common < history.length && line.moves[common] === history[common].san) common++
    if (common > cursor) {
      item = line
      cursor = common
    }
    if (cursor === history.length) break
  }
  return { title: guide.shortTitle, item, cursor }
}

export function searchGuide(guide, query) {
  const key = clean(query)
  const names = [guide.title, guide.shortTitle, guide.name, guide.eco].map(clean)
  if (!key) return guide.lines[0]
  const section = guide.sections.find(s => clean(s.name) === key || clean(s.name) === key + '비교')
  if (section) return guide.lines.find(l => l.section === section.id)
  if (names.includes(key)) return guide.lines[0]
  if (/^[a-e]\d{2}$/.test(key)) return guide.lines.find(l => clean(l.eco) === key) || null
  const line = guide.lines.find(l => [
    l.label, l.variation, l.eco, l.name || '', ...(l.aliases || []),
    guide.shortTitle + l.variation, guide.title + l.label, notation(l.moves), l.moves.join(' '),
  ].some(text => clean(text).includes(key)))
  const family = names.some(text => text.includes(key)) || guide.aliases.some(text => clean(text).includes(key))
  return line || (family ? guide.lines[0] : null)
}

export function matchPgn(line) {
  const { white, black, year, site, round, result } = line.match
  const tags = { Event: line.match.date ? line.match.event : (line.match.event ?? 'World Chess Championship') + ' ' + year,
    Site: line.match.date ? line.match.source : site, Date: line.match.date || year + '.??.??',
    Round: round, White: white, Black: black, Result: result, ECO: line.eco }
  if (line.match.source) {
    tags.Source = line.match.source
    tags.License = line.licenseUrl
    tags.SourceInfo = 'Lichess broadcast, moves only, clocks and annotations removed'
  }
  const header = Object.entries(tags).map(([key, value]) => '[' + key + ' "' + value + '"]').join('\n')
  const rows = []
  for (let i = 0; i < line.moves.length; i += 2) {
    const pair = (i / 2 + 1) + '. ' + line.moves.slice(i, i + 2).join(' ')
    if (!rows.length || rows.at(-1).length + pair.length > 73) rows.push(pair)
    else rows[rows.length - 1] += ' ' + pair
  }
  return header + '\n\n' + rows.join('\n') + ' ' + result + '\n'
}
