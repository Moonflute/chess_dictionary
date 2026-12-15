import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { moveKey, positionKey, replay } from '../src/position.js'

const json = name => JSON.parse(readFileSync(name + '.json', 'utf8'))

export function approvedVideos({ channels, videos }, lines) {
  const allowed = new Map(channels.map(c => [c.id, c]))
  return videos.filter(v => v.status === 'reviewed').map(v => {
    const channel = allowed.get(v.channel)
    assert.ok(channel?.name && /^UC[\w-]{22}$/.test(channel.id), 'Channel must be approved')
    assert.ok(lines.some(line => line.id === v.line) && v.title && v.checked && v.point)
    assert.ok(/^[\w-]{11}$/.test(v.videoId))
    assert.ok(v.start == null || (Number.isInteger(v.start) && v.start >= 0))
    return {
      line: v.line, title: v.title, channel: channel.name, point: v.point,
      url: 'https://www.youtube.com/watch?v=' + v.videoId + (v.start ? '&t=' + v.start + 's' : ''),
    }
  })
}

export function buildStudy(lessons, positions, rapid) {
  const references = json('content/references')
  const raw = json('content/italian')
  const root = raw.root.split(' ')
  const lines = []
  const sections = raw.sections.map(({ id, name, lines: entries }) => {
    for (const { tail, notes = {}, ...meta } of entries) {
      const base = lessons.find(item => item.id === meta.id)
      const moves = base?.moves ?? [...root, ...tail.split(' ')]
      assert.deepEqual(moves.slice(0, root.length), root)
      replay(moves)
      assert.ok(meta.start <= moves.length && !lines.some(line => line.id === meta.id))
      assert.ok(meta.sources.length && meta.sources.every(key => references[key]?.url.startsWith('https://')))
      const byStep = {}
      for (const [step, description] of Object.entries(notes)) {
        const [ply, san] = step.split(' ')
        assert.equal(moves[Number(ply) - 1], san, meta.id + ' ' + step)
        assert.ok(description.trim() && !byStep[ply])
        byStep[ply] = description
      }
      for (const stop of meta.stops ?? []) assert.ok(stop > 0 && stop <= moves.length)
      lines.push({ ...base, ...meta, moves, byStep, section: id })
    }
    return { id, name }
  })
  const videos = approvedVideos(json('content/videos'), lines)
  // Exercises and recorded games stay separate from the book, especially the two Ng5 mistakes.
  const guide = { ...raw, root, sections, lines, references, videos }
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
  return { guide, guidance }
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
