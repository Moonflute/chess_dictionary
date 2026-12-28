import { classifier, locate, locateBoards, scanCandidates } from './recognition'

self.onmessage = ({ data }) => {
  const { gray, width, height, weights, multiple } = data
  if (weights) return self.postMessage(scanCandidates(gray, classifier(weights), data.samples))
  // Fractions of the untrimmed page survive zoom, trimming and the higher
  // resolution render used to read the pieces.
  const normalize = box => box && ({ x:box.x/width, y:box.y/height, size:box.size/width })
  if (multiple) self.postMessage(locateBoards(gray,width,height).map(normalize))
  else self.postMessage(normalize(locate(gray,width,height)))
}
