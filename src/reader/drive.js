import { clientId, verifyOwner } from '../access/owner.js'

// A normal login requests only the two required Drive scopes. Google can
// include read access the owner already granted via the folder dialog.
export const scope = 'https://www.googleapis.com/auth/drive.file'
export const appScope = 'https://www.googleapis.com/auth/drive.appdata'
export const readScope = 'https://www.googleapis.com/auth/drive.readonly'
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
      reject(new TypeError('Google에 연결할 수 없습니다. 인터넷 연결을 확인하세요.'))
    }
    document.head.append(element)
  }))
  return scripts.get(url)
}

export const prepareLogin = () => loadScript('https://accounts.google.com/gsi/client')

function requestAccess(scopes, denied, reuseGrants = false, hint, silent = false) {
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: ['openid', 'email', ...scopes].join(' '), include_granted_scopes: reuseGrants,
      ...(hint && { login_hint: hint }),
      callback: result => {
        const granted = new Set(result.scope?.split(' '))
        if (result.error === 'access_denied') reject(Error(denied))
        else if (['temporarily_unavailable','server_error'].includes(result.error)) {
          reject(new TypeError('Google 인증 서버에 연결하지 못했어요.'))
        }
        else if (result.error || !result.access_token || !(Number(result.expires_in) > 0)) {
          reject(Error('인증을 완료하지 못했습니다. Google 로그인과 Drive 권한을 확인하세요.'))
        } else if (!scopes.every(item => granted.has(item))) {
          reject(Error(denied))
        } else resolve(new Drive(result.access_token, Number(result.expires_in), granted.has(readScope)))
      },
      error_callback: error => reject(Object.assign(
        Error('로그인 창을 열지 못했거나 닫았습니다. 팝업 허용 후 다시 시도하세요.'),
        { popupBlocked: error?.type === 'popup_failed_to_open' },
      )),
    })
    client.requestAccessToken({ prompt: silent ? 'none' : hint ? '' : 'select_account' })
  })
}

export function authorize(hint, { silent = false } = {}) {
  if (silent && !hint) return Promise.reject(Error('기존 Google 계정을 확인할 수 없습니다.'))
  return requestAccess([scope, appScope], '서재를 사용하려면 Google Drive 파일과 앱 데이터 권한을 모두 허용하세요.', true, hint, silent)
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
      .setOrigin(location.origin).setLocale('ko').enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .addView(new picker.DocsView(picker.ViewId.PDFS).setIncludeFolders(true))
      .setCallback(data => {
        if (data.action === picker.Action.PICKED || data.action === picker.Action.CANCEL) {
          drive.controller.signal.removeEventListener('abort', close)
          resolve(data.action === picker.Action.PICKED ? data.docs : null)
          dialog.dispose()
        }
      }).build()
    drive.controller.signal.addEventListener('abort', close, { once: true })
    dialog.setVisible(true)
  })
}

export class Drive {
  constructor(token, seconds, canReadFolders = false) {
    this.expiresAt = Date.now() + seconds * 1000
    this.token = token
    this.canReadFolders = canReadFolders
    this.versions = new Map()
    this.controller = new AbortController()
  }

  close() {
    this.token = null
    this.reader?.close()
    this.reader = null
    this.controller.abort()
  }

  // Called only after verifying the new identity and vault. Keep the same
  // controller, version history and references used by live PDF range reads.
  renew(next) {
    if (!this.permissionId || this.permissionId !== next.permissionId || !next.token ||
        next.expiresAt <= Date.now() || !this.token) throw Error('Drive 연결을 확인하세요.')
    this.token = next.token
    this.expiresAt = next.expiresAt
    this.canReadFolders = next.canReadFolders
    next.close()
  }

  async request(url, options = {}) {
    if (!this.token || Date.now() >= this.expiresAt) {
      this.onExpired?.()
      throw Error('Google 인증이 만료됐습니다.')
    }
    options.signal?.throwIfAborted()
    const signal = options.signal && AbortSignal.any
      ? AbortSignal.any([options.signal, this.controller.signal]) : this.controller.signal
    const token = this.token
    const response = await fetch(url, {
      ...options, cache: 'no-store', signal,
      headers: { Authorization: 'Bearer ' + token, ...options.headers },
    })
    if (response.status === 401) {
      // A late response for the previous token cannot revoke a new login.
      if (this.token === token) this.onExpired?.(Date.now() < this.expiresAt)
      else if (this.token && (!options.method || options.method === 'GET')) return this.request(url, options)
    }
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
    const profile = await identity.json()
    await verifyOwner(profile)
    const result = await this.request(api + 'about?fields=user(permissionId,displayName)')
    const { user } = await result.json()
    if (!user?.permissionId) throw Error('Google 계정을 확인할 수 없습니다.')
    this.permissionId = user.permissionId
    return { ...user, hint: profile.sub }
  }

  get folderReader() {
    if (!this.token || !this.permissionId || Date.now() >= this.expiresAt) return null
    if (this.canReadFolders) return this
    if (this.reader?.token && Date.now() < this.reader.expiresAt) return this.reader
    return null
  }

  async connectFolder() {
    if (this.folderReader) return this.folderReader
    if (!this.token || !this.permissionId) throw Error('다시 로그인하세요.')
    const reader = await requestAccess([readScope], '폴더를 연결하려면 Drive 읽기 권한을 허용하세요.')
    return this.attachFolder(reader)
  }

  // The optional folder grant can have a different expiry. Check its owner
  // independently, including when resuming a previously authorized tab.
  async attachFolder(reader) {
    const stop = () => reader.close()
    this.controller.signal.addEventListener('abort', stop, { once: true })
    try {
      if (!this.token) throw Error('다시 로그인하세요.')
      const user = await reader.account()
      if (!this.token || user.permissionId !== this.permissionId) throw Error('서재와 같은 계정으로 로그인하세요.')
      reader.onExpired = () => {
        stop()
        if (this.reader === reader) {
          this.reader = null
          this.onGrantChange?.()
        }
      }
      this.reader = reader
      await this.onGrantChange?.()
      return reader
    } catch (error) {
      reader.close()
      throw error
    } finally {
      this.controller.signal.removeEventListener('abort', stop)
    }
  }

  async files(params, signal) {
    const query = new URLSearchParams({ pageSize: 1000, ...params,
      fields: 'incompleteSearch,nextPageToken,files(' + params.fields + ')' })
    const files = []
    for (;;) {
      signal?.throwIfAborted()
      const response = await this.request(api + 'files?' + query)
      const page = await response.json()
      if (page.incompleteSearch) throw Error('Drive 목록을 모두 읽지 못했습니다. 다시 시도하세요.')
      files.push(...page.files)
      if (!page.nextPageToken) return files
      query.set('pageToken', page.nextPageToken)
    }
  }

  async privateFiles(...tags) {
    if (!tags.length || tags.some(tag => !/^[0-9a-z-]+$/.test(tag))) throw Error('잘못된 앱 데이터 요청입니다.')
    return this.files({
      spaces: 'appDataFolder', fields: 'id,version,appProperties',
      q: tags.map(tag => "appProperties has { key='chessPrivate' and value='" + tag + "' }").join(' or '),
    })
  }

  async privateFile(tag) {
    return (await this.privateFiles(tag))[0]
  }

  async info(id, fields, signal) {
    const response = await this.request(api + 'files/' + encodeURIComponent(id) + '?fields=' + fields, { signal })
    return response.json()
  }

  async list() {
    const files = await this.files({
      q: "trashed = false and appProperties has { key='chessStudy' and value='v1' }",
      fields: 'id,name,version,appProperties,shared,ownedByMe', spaces: 'drive',
    })
    // Never write into a shared folder or update a shared snapshot.
    files.forEach(requirePrivate)
    return files
  }

  savePrivate(tag, bytes, properties = {}) {
    return this.create({
      name: 'study-' + tag, parents: ['appDataFolder'], mimeType: 'application/octet-stream',
      appProperties: { ...properties, chessPrivate: tag },
    }, bytes)
  }

  async replace(id, data) {
    const response = await this.request(upload + '/' + encodeURIComponent(id) + '?uploadType=media&fields=id,version',
      { method: 'PATCH', headers: { 'Content-Type': data.type }, body: data })
    return response.json()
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

  async download(id, signal, range) {
    return this.request(api + 'files/' + encodeURIComponent(id) + '?alt=media', {
      signal, headers: range ? { Range: range } : undefined,
    })
  }

  async pdfInfo(id, parent, signal) {
    const file = await this.info(id, 'shared,ownedByMe,parents,mimeType,trashed,size,sha256Checksum,capabilities(canDownload)', signal)
    requirePrivate(file)
    if (file.trashed || file.mimeType !== 'application/pdf' || file.capabilities?.canDownload === false) {
      throw Error('Drive에서 읽을 수 있는 PDF인지 확인하세요.')
    }
    if (parent && !file.parents?.includes(parent)) {
      throw Error('원래 폴더에 PDF가 없습니다. 폴더를 다시 불러오세요.')
    }
    return file
  }

  async downloadPdf(id, parent, signal, onProgress) {
    await this.pdfInfo(id, parent, signal)
    const response = await this.download(id, signal)
    if (!onProgress || !response.body?.pipeThrough || typeof TransformStream === 'undefined') return response.blob()
    // Forward chunks to the browser's Blob implementation without holding a
    // second copy of a scanned book in JS memory.
    const total = Number(response.headers.get('Content-Length')) || 0
    let received = 0, nextUpdate = 0
    const stream = response.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        signal?.throwIfAborted()
        received += chunk.byteLength
        if (Date.now() >= nextUpdate || received === total) {
          onProgress(received, total)
          nextUpdate = Date.now() + 200
        }
        controller.enqueue(chunk)
      },
    }))
    return new Response(stream, { headers: { 'Content-Type': 'application/pdf' } }).blob()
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
    const data = new Blob([JSON.stringify({ schema: 1, id, name, count, fields, fileId, cover, parent: book.parent })], { type: 'application/json' })
    let result
    if (existing) {
      result = await this.replace(existing.id, data)
    } else {
      result = await this.create({
        name: name + ' · ' + device.slice(0, 6) + '.json', mimeType: data.type, parents: [parent],
        appProperties: { chessStudy: 'v1', kind: 'record', book: id, device },
      }, data)
    }
    this.versions.set(result.id, result.version)
  }
}
