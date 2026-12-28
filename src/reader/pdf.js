import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker
const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', location.origin).href

// Read ranges from the local Blob so reopening a scanned book does not
// require another full-size ArrayBuffer on the main thread.
const chunk = 512 * 1024
class BookRanges extends PDFDataRangeTransport {
  constructor(file, start) {
    super(file.size, start, true)
    this.file = file
  }
  async requestDataRange(begin, end) {
    const buffer = await this.file.slice(begin, end).arrayBuffer().catch(() => null)
    if (this.file) this.onDataRange(begin, new Uint8Array(buffer))
  }
  abort() { this.file = null }
}

export async function loadPdf(file) {
  const start = new Uint8Array(await file.slice(0, chunk).arrayBuffer())
  const source = file.size <= chunk ? { data: start } : {
    range: new BookRanges(file, start), rangeChunkSize: chunk, disableStream: true, disableAutoFetch: true,
  }
  return getDocument({
    ...source, cMapUrl: assets + 'cmaps/', cMapPacked: true, standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/', iccUrl: assets + 'iccs/', enableXfa: false,
  })
}

export function paint(page, canvas, width, density) {
  const size = page.getViewport({ scale: 1 })
  // Bound peak memory on high-DPR phones and at large zoom factors.
  const scale = Math.min(width * density / size.width, Math.sqrt(6000000 / (size.width * size.height)),
    4096 / Math.max(size.width, size.height))
  const viewport = page.getViewport({ scale })
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  return page.render({ canvas, viewport })
}

export async function inspectPdf(file) {
  const hash = sha256.create()
  for (let start = 0; start < file.size; start += chunk) {
    hash.update(new Uint8Array(await file.slice(start, start + chunk).arrayBuffer()))
  }
  const id = bytesToHex(hash.digest())
  const task = await loadPdf(file)
  try {
    const doc = await task.promise
    const page = await doc.getPage(1)
    const canvas = document.createElement('canvas')
    await paint(page, canvas, 320, 1).promise
    return { id, count: doc.numPages, cover: canvas.toDataURL('image/jpeg', .8) }
  } catch (error) {
    throw Error(error.name === 'PasswordException' ? '암호를 해제한 PDF를 추가하세요.' : 'PDF를 열 수 없습니다. 파일을 확인하세요.')
  } finally {
    await task.destroy()
  }
}
