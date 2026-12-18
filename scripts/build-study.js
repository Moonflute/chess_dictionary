import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { Chess } from 'chess.js'
import { moveKey, positionKey, replay } from '../src/position.js'

const json = name => JSON.parse(readFileSync(name + '.json', 'utf8'))

const nonempty = s => typeof s === 'string' && s.trim().length > 0

// Editorial validation is also available for a local, unpublished candidate list.
export function validateVideos({ channels, videos }, lines) {
  const allowed = new Map()
  for (const channel of channels) {
    assert.ok(nonempty(channel.name) && /^UC[\w-]{22}$/.test(channel.id), 'Invalid YouTube channel')
    assert.ok(channel.language == null || ['ko', 'en'].includes(channel.language), 'Unknown lecture language')
    assert.ok(!allowed.has(channel.id), 'Duplicate channel ' + channel.id)
    allowed.set(channel.id, channel)
  }
  const seen = new Set()
  const originals = new Map()
  for (const v of videos) {
    assert.ok(allowed.has(v.channel), 'Channel must be approved')
    assert.ok(['reviewed', 'draft'].includes(v.status))
    assert.ok(/^[\w-]{11}$/.test(v.videoId) && nonempty(v.title) && nonempty(v.point))
    assert.ok(v.kind == null || v.kind === 'game', 'Unknown video kind')
    const original = originals.get(v.videoId)
    if (original) {
      assert.ok(original.channel === v.channel && original.title === v.title, 'Conflicting video metadata ' + v.videoId)
    } else originals.set(v.videoId, v)
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(v.checked) &&
      new Date(v.checked).toISOString().slice(0, 10) === v.checked, 'Invalid check date')
    assert.ok(v.start == null || (Number.isSafeInteger(v.start) && v.start >= 0))
    assert.ok(nonempty(v.line) !== nonempty(v.family), 'Choose one variation or family')
    assert.ok(lines.some(l => v.line ? l.id === v.line : l.family === v.family), 'Unknown opening for ' + v.videoId)
    const key = [v.line || v.family, v.videoId, v.start ?? 0].join('/')
    assert.ok(!seen.has(key), 'Duplicate lecture ' + key)
    seen.add(key)
  }
  return allowed
}

export function approvedVideos({ channels, videos }, lines) {
  const reviewed = videos.filter(v => v.status === 'reviewed')
  const allowed = validateVideos({ channels, videos: reviewed }, lines)
  return reviewed.map(v => ({
    ...(v.line ? { line: v.line } : { family: v.family }),
    videoId: v.videoId, title: v.title, channel: allowed.get(v.channel).name,
    language: allowed.get(v.channel).language, kind: v.kind, point: v.point, start: v.start,
    url: 'https://www.youtube.com/watch?v=' + v.videoId + (v.start ? '&t=' + v.start + 's' : ''),
  }))
}

function recordedMoves(record) {
  const game = new Chess()
  return record.uci.split(' ').map(uci => {
    const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    assert.equal(moveKey(move), uci)
    return move.san
  })
}

function buildGuide(family, lessons, references, records) {
  const raw = json('content/' + family)
  const root = raw.root.split(' ')
  const lines = []
  const sections = raw.sections.map(({ id, name, lines: entries }) => {
    for (const { tail, path, notes = {}, ...meta } of entries) {
      const base = lessons.find(item => item.id === meta.id)
      const record = records[meta.record]
      assert.equal([base, tail, path, record].filter(Boolean).length, 1, meta.id)
      const moves = record ? recordedMoves(record) : base?.moves ?? path?.split(' ') ?? [...root, ...tail.split(' ')]
      const entry = [raw.root, ...(raw.alternateRoots ?? [])].find(s => (moves.join(' ') + ' ').startsWith(s + ' '))
      assert.ok(entry, meta.id + ' is outside its opening')
      replay(moves)
      assert.ok(Number.isInteger(meta.start) && meta.start >= 0 && meta.start <= moves.length)
      assert.ok(meta.sources.length && meta.sources.every(key => references[key]?.url.startsWith('https://')))
      const byStep = {}
      for (const [step, description] of Object.entries(notes)) {
        const [ply, san] = step.split(' ')
        assert.equal(moves[Number(ply) - 1], san, meta.id + ' ' + step)
        assert.ok(description.trim() && !byStep[ply])
        byStep[ply] = description
      }
      for (const stop of meta.stops ?? []) assert.ok(stop > 0 && stop <= moves.length)
      const item = { ...base, ...meta, family, moves, byStep, section: id, rootPly: entry.split(' ').length }
      if (id === 'routes') assert.ok(item.white && item.black)
      if (record) {
        const route = lines.find(l => l.section === 'routes' && l.id === item.follows)
        assert.ok(route && id === 'game' && record.result && item.annotated <= moves.length)
        const shared = item.shared ?? route.moves.length
        assert.ok(Number.isInteger(shared) && shared >= item.rootPly && shared <= route.moves.length && shared <= item.annotated)
        assert.deepEqual(moves.slice(0, shared), route.moves.slice(0, shared), item.id)
        if (shared < route.moves.length) assert.notEqual(moves[shared], route.moves[shared])
        for (let ply = shared + 1; ply <= item.annotated; ply++) {
          assert.ok(byStep[ply], item.id + ' missing game note ' + ply)
        }
        const { white, black, result, year, site, round, event } = record
        item.match = { white, black, result, year, site, round, event, date: record.date }
        if (item.licenseUrl) item.match.source = references[item.sources[0]].url
      }
      lines.push(item)
    }
    return { id, name }
  })
  const endings = new Map()
  for (const line of lines.filter(l => l.section === 'routes')) {
    const key = positionKey(replay(line.moves).fen())
    if (!endings.has(key)) endings.set(key, [])
    endings.get(key).push(line)
  }
  for (const group of endings.values()) {
    if (group.length < 2) continue
    for (const line of group) line.samePosition = group.filter(l => l !== line).map(l => l.id)
  }
  return { ...raw, id: family, root, sections, lines }
}

export function buildStudy(lessons, positions, rapid) {
  const references = json('content/references')
  const records = json('data/sources/championships')
  for (const [id, record] of Object.entries(json('data/sources/broadcasts'))) {
    assert.ok(!records[id] && /^\d{4}\.\d\d\.\d\d$/.test(record.date) && record.date.startsWith(record.year))
    assert.match(record.archive, /^\d{4}-\d{2}$/)
    assert.ok(references[id].url.startsWith('https://lichess.org/broadcast/'))
    assert.equal(references[id].terms, 'https://creativecommons.org/licenses/by-sa/4.0/')
    records[id] = record
  }
  const guides = json('content/guides').map(id => buildGuide(id, lessons, references, records))
  assert.equal(new Set(guides.map(g => g.id)).size, guides.length)
  const lines = guides.flatMap(guide => guide.lines)
  assert.equal(new Set(lines.map(line => line.id)).size, lines.length, 'Duplicate study ID')
  const media = json('content/videos')
  const videos = approvedVideos(media, lines)
  // A lesson's first study position often precedes the move that identifies its variation.
  for (const [id, step] of Object.entries(media.positions ?? {})) {
    const line = lines.find(l => l.id === id)
    const ply = Number(step.split(' ')[0])
    assert.ok(line && Number.isInteger(ply) && ply >= line.rootPly && ply <= line.moves.length
      && step === ply + ' ' + line.moves[ply - 1], 'Invalid video position: ' + id)
    if (videos.some(v => v.line === id)) line.videoPosition = positionKey(replay(line.moves, ply).fen())
  }
  const guidance = {}
  for (const [path, choices] of Object.entries(json('content/candidates'))) {
    const game = replay(path.split(' '))
    const key = positionKey(game.fen())
    const legal = game.moves({ verbose: true })
    assert.ok(!guidance[key], 'Two editorial orders for one position: ' + path)
    guidance[key] = {}
    for (const [san, text] of Object.entries(choices)) {
      const move = legal.find(m => m.san === san)
      assert.ok(move && text.trim(), path + ' ' + san)
      const uci = moveKey(move)
      // Observed moves can have explanations without becoming book recommendations.
      assert.ok(positions[key]?.next[uci] || rapid.positions[key]?.[uci], path + ' ' + san)
      guidance[key][uci] = text
    }
  }
  return { guides, guidance, references, videos }
}

// Replay offline engine records as part of the build. Engine data stays out of the client.
export function checkTactics() {
  let checked = 0
  for (const file of readdirSync('data/sources').filter(name => name.endsWith('-tactics.json'))) {
    const source = json('data/sources/' + file.slice(0, -5))
    for (const entry of source.analyses) {
      const game = replay(entry.path.split(' '))
      assert.equal(positionKey(game.fen()), entry.fen)
      assert.equal(entry.lines.length, source.multiPV)
      for (const line of entry.lines) {
        assert.equal(line.depth, source.depth)
        replay((entry.path + ' ' + line.moves).split(' '))
      }
      checked++
    }
  }
  return checked
}

export function checkedRapid() {
  const sample = json('data/sources/rapid')
  assert.equal(sample.license, 'CC0-1.0')
  assert.deepEqual(sample.bands, [1200, 1600, 2000])
  assert.equal(sample.sources.length, 12)
  const sum = a => a.reduce((n, x) => n + x, 0)
  assert.equal(sum(Object.values(sample.totals)), 768000)
  for (const source of sample.sources) {
    assert.ok(/^[a-f0-9]{64}$/.test(source.sha256) && /^[a-f0-9]{64}$/.test(source.sampleSha256))
  }
  for (const [key, moves] of Object.entries(sample.positions)) {
    const game = new Chess(key + ' 0 1')
    assert.equal(positionKey(game.fen()), key)
    const legal = new Set(game.moves({ verbose: true }).map(moveKey))
    for (const [uci, values] of Object.entries(moves)) {
      assert.ok(legal.has(uci), key + ' ' + uci)
      assert.equal(values.length, 12)
      assert.ok(values.every(n => Number.isSafeInteger(n) && n >= 0))
    }
    const n = sum(Object.values(moves).flat())
    assert.ok(n >= 200 && n <= sample.totals.accepted)
    if (key === positionKey(new Chess().fen())) assert.equal(n, sample.totals.accepted)
  }
  return sample
}
