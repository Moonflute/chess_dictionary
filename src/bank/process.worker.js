import { classifier, locateBoards, piecesFrom, readDiagram, scanCandidates } from '../learning/recognition.js'
import weights from '../learning/pieces.bin?url'
import { setupFen } from '../reader/study.js'
import { gradeRow } from './grade.js'

let classify
async function processPage({ gray, width, height, locate, boxes, samples, rows }) {
  if (rows) return rows.map(gradeRow)
  if (locate) return locateBoards(gray,width,height)
  if (!classify) {
    const response = await fetch(weights)
    if (!response.ok) throw Error('기물 인식 모델을 불러오지 못했어요.')
    classify = classifier(await response.arrayBuffer())
  }
  return boxes.map(box => {
    const { tiles } = readDiagram(gray,width,height,box)
    const top = scanCandidates(tiles,classify,samples)[0]
    if (!top) return { issue:'기물 배치 확인' }
    const { pieces,unsure } = piecesFrom(top.cells,false)
    return { position: setupFen(pieces,'w','').split(' ')[0], uncertain: top.invalid || !!unsure.length }
  })
}

self.onmessage = async ({ data }) => {
  try { self.postMessage({ result: await processPage(data) }) }
  catch (error) { self.postMessage({ error: error.message }) }
}
