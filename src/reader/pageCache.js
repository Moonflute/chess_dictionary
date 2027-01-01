import { openRecord, sealRecord } from '../access/sealed.js'

// One local, encrypted image per large book. Keep this separate from
// synchronized book fields and from the original PDF and ink layers.
export function pageCache(key, get, put, prefix = 'reading-page:') {
  return {
    async load(id, page) {
      const name = prefix + id
      try {
        const record = await get(name)
        if (!record) return null
        const image = await openRecord(key, name, record)
        return image.page === page ? image : null
      } catch { return null }
    },
    async save(id, image) {
      if (image.src.length > 1024 * 1024) return
      const name = prefix + id
      try {
        await put(name, await sealRecord(key, name, image))
      } catch { /* A full device must still be able to read. */ }
    },
  }
}

// Capture only the settled page. Avoid encoding every page during a fast
// scroll, and cap the dimensions independently of screen density and zoom.
export function rememberPage(canvas, save) {
  let cancelled = false
  const timer = setTimeout(() => {
    const scale = Math.min(1, 1600 / Math.max(canvas.width, canvas.height))
    let image = canvas
    if (scale < 1) {
      image = document.createElement('canvas')
      image.width = Math.round(canvas.width * scale)
      image.height = Math.round(canvas.height * scale)
      const context = image.getContext('2d')
      if (!context) return
      context.drawImage(canvas, 0, 0, image.width, image.height)
    }
    image.toBlob(blob => {
      if (!blob || cancelled || blob.size > 768 * 1024) return
      const reader = new FileReader()
      reader.onload = () => { if (!cancelled) save(reader.result) }
      reader.readAsDataURL(blob)
    }, 'image/jpeg', .9)
  }, 400)
  return () => { cancelled = true; clearTimeout(timer) }
}
