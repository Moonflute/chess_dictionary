import { classifier, locate, scanCandidates } from './recognition'

self.onmessage = ({ data }) => {
  if (data.weights) self.postMessage(scanCandidates(data.gray, classifier(data.weights)))
  else self.postMessage(locate(data.gray, data.width, data.height))
}
