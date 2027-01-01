import { SQUARES } from 'chess.js'
import { encodeShape } from '../learning/printStyle.js'
import { checkSetup, placement, setupPieces, validDiagramFen } from './study.js'

export function validSamples(samples) {
  return Array.isArray(samples) && samples.length<=64 &&
    samples.every(s => Number.isInteger(s?.tile) && s.tile>=0 && s.tile<64 &&
      typeof s.symbol==='string' && /^[.KQRBNPkqrbnp]$/.test(s.symbol) &&
      (s.from===undefined || (typeof s.from==='string' && /^[.KQRBNPkqrbnp]$/.test(s.from))) &&
      typeof s.shape==='string' && /^[A-Za-z0-9+/]{134}==$/.test(s.shape))
}

export function validDiagram(value) {
  if (value === null) return true
  if (!value || !['white','black'].includes(value.orientation)) return false
  const { x,y,size,height,fen,samples } = value
  if (![x,y,size,height].every(Number.isFinite) || x<0 || y<0 || size<=0 || height<=0 ||
      x+size>1.001 || y+height>1.001 || !validSamples(samples)) return false
  if (value.diagram !== undefined) return value.diagram===true && validDiagramFen(fen)
  try { return checkSetup(fen) === fen } catch { return false }
}

export function savedBoards(book,page) {
  return Object.entries(book.fields)
    .filter(([key,f])=>key.startsWith('diagram:'+page+':') && f.value)
    .map(([key,{ value }])=>({ ...value,key }))
    .sort((a,b)=>a.y-b.y || a.x-b.x)
}

export function matchingBoard(saved, box) {
  // A detection can move by a few pixels between displays. Match the printed
  // area, never its ordinal in the list of detections.
  return saved.find(s=>Math.abs(s.size-box.size)<s.size*.22 &&
    Math.abs(s.x-box.x)<s.size*.16 && Math.abs(s.y-box.y)<s.height*.16)
}

export function pageRegions(saved, found = []) {
  if (!saved.length) return found
  return [...saved, ...found.filter(box=>!matchingBoard(saved,box))]
    .sort((a,b)=>Math.abs(a.y-b.y)<.025 ? a.x-b.x : a.y-b.y)
}

// Limit work per classification regardless of how many pages were studied.
export function bookSamples(book, log = {}) {
  const samples = [], shapes = new Map()
  const entries = Object.entries(book.fields).filter(([key,f])=>key.startsWith('diagram:') && f.value)
  // Problem edits sync in the private problem log. Never overwrite the
  // reader's saved board, orientation, or move history with a puzzle.
  for (const [key,field] of Object.entries(log)) {
    if (key.startsWith(book.id+':') && key.endsWith(':edit') && field.value?.samples?.length &&
        !log[key.replace(/:edit$/,':deleted')]?.value) entries.push([key,field])
  }
  for (const [,field] of entries.sort((a,b)=>b[1].at-a[1].at)) {
    for (const s of field.value.samples) {
      const seen = shapes.get(s.symbol) || new Set()
      if (seen.size>=12 || seen.has(s.shape)) continue
      seen.add(s.shape)
      shapes.set(s.symbol,seen)
      samples.push(s)
    }
  }
  return samples
}

export function rememberDiagram(book,page,box,fen,orientation,gray,initial) {
  const prior = matchingBoard(savedBoards(book,page),box)
  const key = prior?.key || ['diagram',page,Math.round(box.x*1000)+'-'+Math.round(box.y*1000)].join(':')
  const final = setupPieces(fen)
  const samples = new Map((prior?.samples || []).map(s=>[s.tile,s]))
  for (let tile=0; tile<64; tile++) {
    const symbol = final[SQUARES[orientation==='black' ? 63-tile : tile]] || '.'
    if ((initial[tile]?.symbol === symbol && !initial[tile].inferred) || (!initial.length && symbol === '.')) {
      // A rescan may have replaced a previous correction. Never keep a
      // conflicting label for a tile the reader just confirmed.
      if (samples.get(tile)?.symbol !== symbol) samples.delete(tile)
      continue
    }
    const from = initial[tile]?.symbol
    samples.set(tile,{ tile,symbol,shape:encodeShape(gray,tile), ...(from && from!==symbol && { from }) })
  }
  return { [key]:{ ...box, ...placement(fen), orientation, samples:[...samples.values()] } }
}
