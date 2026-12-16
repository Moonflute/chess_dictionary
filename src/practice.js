// All indices refer to the position BEFORE the requested move in a guide.
// Never mutate the exploration history, the lesson cursor or the stored moves.
export const limitOf = line => line.annotated ?? line.moves.length

export function begin(line, side = 'both', { from = 0, retry } = {}) {
  const end = limitOf(line)
  const questions = Array.from({ length: end }, (_, i) => i).filter(i =>
    i >= from && (!retry || retry.includes(i)) &&
    (side === 'both' || (i % 2 === 0 ? 'white' : 'black') === side))
  if (!questions.length) return null
  return {
    side, questions, index: 0, missed: [], cursor: questions[0],
    last: null, wrong: '', hint: false, done: false, retry: !!retry,
  }
}

export function answer(line, session, san) {
  if (session.done) return session
  const { cursor, questions, index, missed } = session
  if (san !== line.moves[cursor]) {
    return {
      ...session, wrong: san || '', hint: session.hint || !san,
      missed: missed.includes(cursor) ? missed : [...missed, cursor],
    }
  }
  // Skip the opponent's replies, or jump directly to the next review position.
  const next = questions[index + 1]
  return {
    ...session, index: index + 1, last: cursor, wrong: '', hint: false,
    cursor: next ?? (session.retry ? cursor + 1 : limitOf(line)),
    done: next == null,
  }
}

export function recordResult(previous, session) {
  if (!session.done) return previous
  // Don't clear another side's mistakes when only one side was practiced.
  const rest = (previous?.missed || []).filter(i => !session.questions.includes(i))
  return {
    saved: !!previous?.saved, rounds: (previous?.rounds || 0) + 1,
    missed: [...rest, ...session.missed].sort((a, b) => a - b),
    total: session.questions.length, correct: session.questions.length - session.missed.length,
  }
}

export const progressKey = 'opening-study-v1'

export function readProgress(raw, guides) {
  const saved = JSON.parse(raw || '{}')
  const records = {}
  for (const line of guides.flatMap(g => g.lines)) {
    const value = saved?.[line.id]
    if (!value || typeof value !== 'object') continue
    const bookmark = value.saved === true
    if (bookmark) records[line.id] = { saved: true }
    const limit = limitOf(line)
    const { total, correct, rounds, missed } = value
    if (![total, correct, rounds].every(Number.isSafeInteger) || total < 1 || total > limit ||
        correct < 0 || correct > total || rounds < 1 || !Array.isArray(missed)) continue
    records[line.id] = {
      saved: bookmark, total, correct, rounds,
      missed: [...new Set(missed.filter(i => Number.isInteger(i) && i >= 0 && i < limit))],
    }
  }
  return records
}
