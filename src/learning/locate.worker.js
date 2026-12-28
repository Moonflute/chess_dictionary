import { locate } from './recognition'

self.onmessage = ({ data }) => self.postMessage(locate(data.gray, data.width, data.height))
