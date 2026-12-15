import { moveKey, notation, positionKey } from './position.js'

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
}

const variants = {
  'Normal Variation': '기본형', 'Giuoco Piano': '주오코 피아노',
  'Hungarian Defense': '헝가리 디펜스', 'Two Knights Defense': '투 나이츠 디펜스',
  'Morphy Defense': '모피 디펜스', 'Berlin Defense': '베를린 디펜스',
  'Classical Variation': '클래시컬 변형', 'Exchange Variation': '교환 변형',
  'Mieses Variation': '미제스 변형', 'Giuoco Pianissimo': '피아니시모',
  'London System': '런던 시스템', 'Najdorf Variation': '나이도프 변형',
  'Dragon Variation': '드래곤 변형', 'Advanced Variation': '전진 변형',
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
  const matches = []
  for (const { item, terms } of index) {
    if (!terms.some(t => t.includes(key))) continue
    const rank = terms.includes(key) ? 0 : terms.some(t => t.startsWith(key)) ? 1 : 2
    matches.push({ item, rank })
  }
  return matches.sort((a, b) => a.rank - b.rank || Number(!!b.item.id) - Number(!!a.item.id)
    || a.item.moves.length - b.item.moves.length).map(m => m.item)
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
    note = data.positions[positionKey(move.before)]?.next[moveKey(move)]?.note
  }
  const path = history.map(move => move.san).join(' ')
  return { lastNamed, note: exceptions[path] || data.notes[path] || note }
}

const exceptions = {
  'e4 e5 Nf3 Nc6 Bc4 Bc5 Ng5': '주의! d8 퀸의 대각선이 열려 있어 흑이 Qxg5로 나이트를 잡습니다. 3...Nf6와의 차이를 살펴보세요.',
  'e4 e5 Nf3 Nc6 Bc4 Be7 Ng5': '퀸의 길은 막혔지만 e7의 비숍이 Bxg5로 나이트를 직접 잡습니다.',
  'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 Nxe5': '흑은 Qd4로 나이트와 e4 폰을 동시에 노립니다. 백이 폰 하나를 그대로 지킬 수 있는 상황은 아닙니다.',
}

export function candidates(data, game) {
  const current = data.positions[positionKey(game.fen())]
  const played = game.history().join(' ')
  const preferred = priorities[played]?.split(' ') || []
  const choices = Object.entries(current?.next || {}).map(([uci, move]) => {
    const target = data.positions[move.target]
    const opening = data.openings[target.index]
    const path = (played + ' ' + move.san).trim()
    const course = data.lessons.find(x => (x.moves.join(' ') + ' ').startsWith(path + ' '))
    const order = preferred.indexOf(move.san)
    return {
      uci, san: move.san, opening, course,
      title: opening ? displayName(opening) : course?.variation,
      note: shortNotes[path] || move.note,
      order: order >= 0 ? order : course ? 20 : move.note ? 30 : 40,
    }
  })
  return choices.sort((a, b) => a.order - b.order || a.san.localeCompare(b.san, 'en'))
}
