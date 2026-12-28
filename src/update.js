// Browsers cache failed module imports for the lifetime of a document, so
// retry in a fresh document through a route older service workers don't own.
export function isModuleFailure(message) {
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|loading chunk .+ failed/i.test(message || '')
}

export function openLatest() {
  const path = new URL(import.meta.env.BASE_URL+'update.html',location.origin)
  path.searchParams.set('v',Date.now())
  location.replace(path.href)
}

export const updateMessage = '앱 파일을 불러오지 못했어요. 인터넷 연결을 확인하고 최신 버전으로 열어 주세요.'
