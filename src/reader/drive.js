import { clientId, verifyOwner } from '../access/owner.js'

// Only use files the app created, explicit Picker grants, and the signed-in
// user's non-shareable app data folder. No access to the rest of their Drive.
export const scope = 'https://www.googleapis.com/auth/drive.file'
export const appScope = 'https://www.googleapis.com/auth/drive.appdata'
const api = 'https://www.googleapis.com/drive/v3/'
const upload = 'https://www.googleapis.com/upload/drive/v3/files'
const folderType = 'application/vnd.google-apps.folder'
const scripts = new Map()

function requirePrivate(file) {
  if (file.shared || !file.ownedByMe) {
    throw Error('공유 중이거나 다른 계정이 소유한 파일 또는 폴더가 있습니다. 내 Drive에서 공유를 해제한 뒤 다시 시도하세요.')
  }
}

function loadScript(url) {
  if (!scripts.has(url)) scripts.set(url, new Promise((resolve, reject) => {
    const element = document.createElement('script')
    element.src = url
    element.onload = resolve
    element.onerror = () => {
      scripts.delete(url)
      reject(Error('Google에 연결할 수 없습니다. 인터넷 연결을 확인하세요.'))
    }
    document.head.append(element)
  }))
  return scripts.get(url)
}

export const prepareLogin = () => loadScript('https://accounts.google.com/gsi/client')

export function authorize() {
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: ['openid', 'email', scope, appScope].join(' '), include_granted_scopes: false,
      callback: result => {
        if (result.error || !result.access_token || !(Number(result.expires_in) > 0)) {
          reject(Error('인증을 완료하지 못했습니다. Google 로그인과 Drive 권한을 확인하세요.'))
        } else if (![scope, appScope].every(item => result.scope?.split(' ').includes(item))) {
          reject(Error('서재를 사용하려면 Google Drive 파일과 앱 데이터 권한을 모두 허용하세요.'))
        } else resolve(new Drive(result.access_token, Number(result.expires_in)))
      },
      error_callback: () => reject(Error('로그인 창을 열지 못했거나 닫았습니다. 팝업 허용 후 다시 시도하세요.')),
    })
    client.requestAccessToken({ prompt: 'select_account' })
  })
}

export async function pickPdf(drive, config) {
  await loadScript('https://apis.google.com/js/api.js')
  await new Promise((resolve, reject) => window.gapi.load('picker', {
    callback: resolve, onerror: () => reject(Error('Google Picker를 열 수 없습니다.')),
  }))
  const picker = window.google.picker
  return new Promise(resolve => {
    if (!drive.token) return resolve(null)
    const close = () => { dialog.dispose(); resolve(null) }
    const dialog = new picker.PickerBuilder()
      .setOAuthToken(drive.token).setDeveloperKey(config.apiKey).setAppId(config.clientId.split('-')[0])
      .setOrigin(location.origin).setLocale('ko').addView(new picker.DocsView(picker.ViewId.PDFS))
      .setCallback(data => {
        if (data.action === picker.Action.PICKED || data.action === picker.Action.CANCEL) {
          drive.controller.signal.removeEventListener('abort', close)
          resolve(data.action === picker.Action.PICKED ? data.docs[0] : null)
          dialog.dispose()
        }
      }).build()
    drive.controller.signal.addEventListener('abort', close, { once: true })
    dialog.setVisible(true)
  })
}

export class Drive {
  constructor(token, seconds) {
    this.expiresAt = Date.now() + seconds * 1000
    this.token = token
    this.versions = new Map()
    this.controller = new AbortController()
  }

  close() {
    this.token = null
    this.controller.abort()
  }

  async request(url, options = {}) {
    if (!this.token || Date.now() >= this.expiresAt) {
      this.onExpired?.()
      throw Error('Google 인증이 만료됐습니다.')
    }
    const response = await fetch(url, {
      ...options, cache: 'no-store', signal: this.controller.signal,
      headers: { Authorization: 'Bearer ' + this.token, ...options.headers },
    })
    if (response.status === 401) this.onExpired?.()
    if (!response.ok) {
      const message = {
        401: 'Google 인증이 만료됐습니다. Drive를 다시 연결하세요.',
        403: 'Drive API 사용 설정, 파일 권한과 남은 용량을 확인하세요.',
        404: 'Drive에서 파일을 찾을 수 없습니다. 원본의 위치와 권한을 확인하세요.',
      }[response.status]
      throw Object.assign(Error(message || 'Drive 연결에 실패했습니다. 잠시 후 다시 시도하세요.'), { status: response.status })
    }
    return response
  }

  async account() {
    // Ask Google for the identity belonging to this exact access token. No
    // client-supplied email, local first-login binding or decoded JWT claims.
    const identity = await this.request('https://openidconnect.googleapis.com/v1/userinfo')
    await verifyOwner(await identity.json())
    const result = await this.request(api + 'about?fields=user(permissionId,displayName)')
    const { user } = await result.json()
    if (!user?.permissionId) throw Error('Google 계정을 확인할 수 없습니다.')
    return user
  }

  async privateFile(tag) {
    if (!/^[0-9a-f-]+$/.test(tag)) throw Error('잘못된 앱 데이터 요청입니다.')
    const query = new URLSearchParams({
      spaces: 'appDataFolder', fields: 'files(id)',
      q: "appProperties has { key='chessPrivate' and value='" + tag + "' }",
    })
    const result = await this.request(api + 'files?' + query)
    return (await result.json()).files[0]
  }

  savePrivate(tag, bytes) {
    return this.create({
      name: 'study-' + tag, parents: ['appDataFolder'], mimeType: 'application/octet-stream',
      appProperties: { chessPrivate: tag },
    }, bytes)
  }

  async list() {
    const files = []
    const query = new URLSearchParams({
      q: "trashed = false and appProperties has { key='chessStudy' and value='v1' }",
      fields: 'nextPageToken,files(id,name,version,appProperties,shared,ownedByMe)', pageSize: 1000, spaces: 'drive',
    })
    for (;;) {
      const response = await this.request(api + 'files?' + query)
      const page = await response.json()
      // Do not update even a single shared snapshot or create new files
      // inside a folder the owner has since shared with someone else.
      page.files.forEach(requirePrivate)
      files.push(...page.files)
      if (!page.nextPageToken) break
      query.set('pageToken', page.nextPageToken)
    }
    return files
  }

  async folders(files) {
    const find = async (kind, name, parent) => {
      const existing = files.find(f => f.appProperties.kind === kind)
      if (existing) return existing.id
      const response = await this.request(api + 'files', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: folderType, parents: [parent], appProperties: { chessStudy: 'v1', kind } }),
      })
      return (await response.json()).id
    }
    const root = await find('library', 'Chess Library', 'root')
    return { root, books: await find('books', 'Books', root), study: await find('study', 'Study', root) }
  }

  async download(id) {
    return this.request(api + 'files/' + encodeURIComponent(id) + '?alt=media')
  }

  async downloadPdf(id) {
    const info = await this.request(api + 'files/' + encodeURIComponent(id) + '?fields=shared,ownedByMe')
    requirePrivate(await info.json())
    return (await this.download(id)).blob()
  }

  async create(metadata, file) {
    const response = await this.request(upload + '?uploadType=resumable&fields=id,version', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': metadata.mimeType,
        'X-Upload-Content-Length': String(file.size) },
      body: JSON.stringify(metadata),
    })
    const url = new URL(response.headers.get('Location'))
    if (url.origin !== 'https://www.googleapis.com') throw Error('업로드 주소를 확인할 수 없습니다.')
    const result = await this.request(url, { method: 'PUT', body: file, headers: { 'Content-Type': metadata.mimeType } })
    return result.json()
  }

  async addPdf(book, file, parent) {
    const result = await this.create({
      name: book.name + '.pdf', parents: [parent], mimeType: 'application/pdf',
      appProperties: { chessStudy: 'v1', kind: 'pdf', book: book.id, pages: String(book.count) },
    }, file)
    return result.id
  }

  async write(book, device, existing, parent) {
    const { id, name, count, fields, fileId, cover } = book
    const data = new Blob([JSON.stringify({ schema: 1, id, name, count, fields, fileId, cover })], { type: 'application/json' })
    let result
    if (existing) {
      const response = await this.request(upload + '/' + existing.id + '?uploadType=media&fields=id,version',
        { method: 'PATCH', headers: { 'Content-Type': data.type }, body: data })
      result = await response.json()
    } else {
      result = await this.create({
        name: name + ' · ' + device.slice(0, 6) + '.json', mimeType: data.type, parents: [parent],
        appProperties: { chessStudy: 'v1', kind: 'record', book: id, device },
      }, data)
    }
    this.versions.set(result.id, result.version)
  }
}
