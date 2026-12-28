import { digest } from './owner.js'
import { catalogHash } from './catalog.js'
import { samples } from '../reader/samples.js'

export async function unpack(file) {
  if (file.size > 12 * 1024 * 1024 || await digest(await file.arrayBuffer()) !== catalogHash) {
    throw Error('이 버전의 학습 자료와 일치하지 않습니다. Chess-Study.chess 파일을 선택하세요.')
  }
  const stream = file.stream().pipeThrough(new DecompressionStream('gzip'))
  const { version, data, pdf } = await new Response(stream).json()
  if (version !== 1 || !data?.openings?.length || !data.guides?.length ||
    samples.some(sample => !pdf?.[sample.id])) throw Error('학습 자료를 확인하세요.')
  return {
    data,
    sampleFile(id) {
      const bytes = Uint8Array.from(atob(pdf[id]), c => c.charCodeAt(0))
      return new Blob([bytes], { type: 'application/pdf' })
    },
  }
}

const cacheId = 'catalog:' + catalogHash

export async function loadCatalog(drive, storage) {
  const file = await drive?.privateFile(catalogHash)
  if (drive && !file) return null
  // An encrypted cache is optional. Check the pack digest on every use.
  try {
    const cached = await storage?.getCatalog?.(cacheId)
    if (cached) return await unpack(cached)
  } catch { /* Fetch a fresh copy if possible. */ }
  if (!file) return null
  const bytes = await (await drive.download(file.id)).blob()
  const catalog = await unpack(bytes)
  await storage?.saveCatalog?.(cacheId, bytes).catch(() => {})
  return catalog
}

export async function installCatalog(drive, file, storage) {
  const catalog = await unpack(file)
  await drive.savePrivate(catalogHash, file)
  await storage?.saveCatalog?.(cacheId, file).catch(() => {})
  return catalog
}
