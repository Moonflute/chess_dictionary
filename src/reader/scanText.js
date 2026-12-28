import { paint } from './pdf'
import { ocrNotation } from './pageText'

// Loading the OCR runtime is deliberately opt-in. Neither the PDF nor its
// extracted text is sent to a recognition service.
export async function scanText(doc, number, signal, progress) {
  const base = new URL(import.meta.env.BASE_URL+'assets/ocr/',location.origin).href
  const canvas = document.createElement('canvas')
  const page = await doc.getPage(number)
  signal.throwIfAborted()
  const task = paint(page,canvas,1600,1)
  let worker
  let fail
  const interrupted = new Promise((_,reject)=>{ fail = reject })
  const stop = () => { task.cancel(); fail(signal.reason) }
  signal.addEventListener('abort',stop,{ once:true })
  try {
    const [,ocr] = await Promise.race([Promise.all([task.promise,import('tesseract.js')]),interrupted])
    signal.throwIfAborted()
    const loading = ocr.createWorker('eng',1,{
      workerPath:base+'worker.min.js', workerBlobURL:false,
      corePath:base+'tesseract-core-lstm.wasm.js', langPath:base, cacheMethod:'none',
      logger:message=>{
        if (message.status==='recognizing text' && !signal.aborted) progress(Math.round(message.progress*100))
      },
      errorHandler:fail,
    })
    // A worker which finishes loading after cancellation still needs cleanup.
    worker = await Promise.race([loading.then(instance=>{
      if (signal.aborted) instance.terminate()
      return instance
    }),interrupted])
    signal.throwIfAborted()
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode:'11', user_defined_dpi:'300' }),interrupted])
    const { data } = await Promise.race([worker.recognize(canvas,{}, { blocks:true, text:true }),interrupted])
    return ocrNotation(data.blocks || [],canvas.width,canvas.height)
  } finally {
    signal.removeEventListener('abort',stop)
    worker?.terminate()
    canvas.width = canvas.height = 0
  }
}
