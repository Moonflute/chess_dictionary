import { hashPdf } from './onlinePdf.js'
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

export function loadPdf(file) {
  const controller = new AbortController()
  let task, closing, onReadError, failed
  function destroy() {
    controller.abort()
    if (task) closing ??= task.destroy()
    return closing
  }
  const promise = new Promise((resolve, reject) => {
    // Range transport has no error channel. Stop the worker on a failed
    // read even after the first page, rather than leaving it waiting for bytes.
    function fail(error) {
      failed = error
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
  return { promise, destroy, listen(callback) {
    onReadError = callback
    if (failed) callback(failed)
    return () => { onReadError = null }
  } }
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

export async function inspectPdf(file, signal) {
  const id = file.online ? file.hash : await hashPdf(file, signal)
  signal?.throwIfAborted()
  const task = loadPdf(file)
  signal?.addEventListener('abort', task.destroy, { once: true })
  try {
    const doc = await task.promise
    const page = await doc.getPage(1)
    const canvas = document.createElement('canvas')
    await paint(page, canvas, 320, 1).promise
    const info = { id, count: doc.numPages, cover: canvas.toDataURL('image/jpeg', .8) }
    signal?.throwIfAborted()
    // Some scanned books have a flat page tree spread over the entire file.
    // Hand the live worker to the reader instead of fetching that tree twice.
    if (file.online) file.prepared = task
    return info
  } catch (error) {
    signal?.throwIfAborted()
    if (file.online && error.name === 'Error') throw error
    throw Error(error.name === 'PasswordException' ? '암호를 해제한 PDF를 추가하세요.' : 'PDF를 열 수 없습니다. 파일을 확인하세요.')
  } finally {
    signal?.removeEventListener('abort', task.destroy)
    if (file.prepared !== task) await task.destroy()
  }
}
