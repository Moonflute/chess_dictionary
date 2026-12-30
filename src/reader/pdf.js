import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { pdfSource } from './pdfSource.js'

GlobalWorkerOptions.workerSrc = worker
const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', location.origin).href

class BookRanges extends PDFDataRangeTransport {
  constructor(source, controller, fail) {
    super(source.size, source.start, true)
    this.read = source.read
    this.controller = controller
    this.fail = fail
  }
  async requestDataRange(begin, end) {
    const { signal } = this.controller
    try {
      const bytes = await this.read(begin, end)
      if (!signal.aborted) this.onDataRange(begin, bytes)
    } catch (error) {
      if (!signal.aborted) this.fail(error)
    }
  }
  abort() { this.controller.abort() }
}

export function loadPdf(file, onReadError) {
  const controller = new AbortController()
  let task, closing
  function destroy() {
    controller.abort()
    if (task) closing ??= task.destroy()
    return closing
  }
  const promise = new Promise((resolve, reject) => {
    // Range transport has no error channel. Stop the worker on a failed
    // read even after the first page, rather than leaving it waiting for bytes.
    function fail(error) {
      reject(error)
      onReadError?.(error)
      destroy()?.catch(() => {})
    }
    pdfSource(file, controller.signal).then(source => {
      controller.signal.throwIfAborted()
      const input = source.data ? { data: source.data } : {
        range: new BookRanges(source, controller, fail), rangeChunkSize: source.rangeChunkSize,
        disableStream: true, disableAutoFetch: true,
      }
      task = getDocument({
        ...input, cMapUrl: assets + 'cmaps/', cMapPacked: true, standardFontDataUrl: assets + 'standard_fonts/',
        wasmUrl: assets + 'wasm/', iccUrl: assets + 'iccs/', enableXfa: false,
      })
      return task.promise
    }).then(resolve, reject)
  })
  return { promise, destroy }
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
  const chunk = 512 * 1024
  const hash = sha256.create()
  for (let start = 0; start < file.size; start += chunk) {
    hash.update(new Uint8Array(await file.slice(start, start + chunk).arrayBuffer()))
  }
  const id = bytesToHex(hash.digest())
  const task = loadPdf(file)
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
