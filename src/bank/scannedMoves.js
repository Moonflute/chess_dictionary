// Scans often OCR a figurine as punctuation. Only propose a move when the
// destination, capture and check markers identify one legal move. Leave
// ambiguities for the owner rather than using an engine evaluation as a key.
export function scanLine(game, excerpt) {
  const compact = excerpt.replace(/\s/g,'').replaceAll('×','x')
  const start = compact.match(/^1(\.{3}|\.)/)
  const moves = []
  if (!start || (start[1] === '...') !== (game.turn() === 'b')) return moves
  let rest = compact.slice(start[0].length)
  for (let i=0; i<20; i++) {
    const m = rest.match(/^(?:\d+\.+)?([^0-9()[\]]{0,6}?)([a-h][1-8])([+#]?)([!?]*)/)
    if (!m || m[4].includes('?')) break
    const choices = game.moves({ verbose:true }).filter(move => move.to === m[2] &&
      move.san.includes('x') === /x/i.test(m[1]) && (!m[3] || move.san.endsWith(m[3])))
    if (choices.length !== 1) break
    const san = game.move(choices[0]).san
    moves.push(san)
    if (san.endsWith('#')) break
    rest = rest.slice(m[0].length)
  }
  return moves
}
