import { classifier, locate, locateBoards, readDiagram, scanCandidates } from './recognition'

self.onmessage = ({ data }) => {
  const { gray, width, height, weights, multiple } = data
  if (weights) {
    const { box, tiles } = readDiagram(gray,width,height,data.region)
    const options = scanCandidates(tiles,classifier(weights),data.samples,{ allowDiagram:true })
    return self.postMessage({ box, options, tiles }, [tiles.buffer])
  }
  // Fractions of the untrimmed page survive zoom, trimming and the higher
  // resolution render used to read the pieces.
  const normalize = box => box && ({ x:box.x/width, y:box.y/height, size:box.size/width,
    height:(box.height || box.size)/height })
  if (multiple) self.postMessage(locateBoards(gray,width,height).map(normalize))
  else self.postMessage(normalize(locate(gray,width,height)))
}
