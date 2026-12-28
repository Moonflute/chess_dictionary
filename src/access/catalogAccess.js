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

export async function loadCatalog(drive) {
  const file = await drive.privateFile(catalogHash)
  if (!file) return null
  return unpack(await (await drive.download(file.id)).blob())
}

export async function installCatalog(drive, file) {
  const catalog = await unpack(file)
  await drive.savePrivate(catalogHash, file)
  return catalog
}
