import { problemKey, selfCheck } from './store.js'

// The denominator is the number of registered, non-deleted positions. A
// correction makes a question playable but is not an automatic recognition.
export function conversionReport(rows) {
  let recognized = 0, corrected = 0, manual = 0
  const reasons = new Map()
  for (const row of rows) {
    if (!row.review) {
      if (row.originalIssue || row.manualPlacement) corrected++
      else recognized++
    } else if (selfCheck(row)) manual++
    else reasons.set(row.review, (reasons.get(row.review) || 0) + 1)
  }
  const total = rows.length
  return {
    total, recognized, corrected, manual, review:total-recognized-corrected-manual,
    rate:total ? recognized===total ? 100 : Math.min(99.9,Math.round(recognized*1000/total)/10) : null,
    reasons:[...reasons].sort((a,b) => b[1]-a[1]),
  }
}

// Match against the original PDF coordinates. Re-read adjacent answers so a
// solution never extends into the next exercise, even across two columns.
export function retryPlan(targets, previous) {
  const wanted = new Map(targets.map(row => [problemKey('',row), row]))
  const pages = new Set(targets.map(row => row.page))
  const answers = new Set(targets.map(row => row.answerPage).filter(Boolean))
  const read = new Set(pages)
  for (const n of answers) { read.add(n); read.add(n+1) }
  for (const row of previous) if (read.has(row.answerPage)) read.add(row.page)
  // Without an answer reference we must search the text index for a link.
  const indexed = targets.every(row => row.answerPage)
  return {
    pages, wanted,
    include:n => !indexed || read.has(n),
    match(row) { return wanted.get(problemKey('',row)) },
  }
}
