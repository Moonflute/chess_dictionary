import { authorize, prepareLogin } from '../reader/drive.js'
import { cacheEnabled, loginKey, openLocalLibrary, rememberedDevice, unlockStorage } from '../reader/storage.js'
import { deviceLifetime } from './deviceSession.js'
import { forgetSession, hasSession, logoutStamp, readSession, rememberSession } from './tabSession.js'

export const expired = '인증이 만료됐습니다. 다시 로그인하세요.'
export const temporary = error => error instanceof TypeError || error.status >= 500 || error.status === 429
const day = 86400000

// The GIS token client can require a popup even with prompt=none. Do not
// block local reading, leave a stalled attempt active or prompt for consent.
async function silentGrant(hint, valid) {
  if (!hint) return null
  let timer
  const request = async () => {
    await prepareLogin()
    if (!timer || !valid()) return null
    const drive = await authorize(hint, { silent:true })
    if (timer) return drive
    drive.close()
    return null
  }
  try {
    return await Promise.race([
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 6000) }),
      request(),
    ])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    timer = null
  }
}

// Device trust and Drive access are independent. A trusted device with
// caching enabled can display its local books while Drive is verified.
export async function resumeLibrary(stamp, stale, prepareApp) {
  const saved = await rememberedDevice(stamp)
  const inTab = hasSession()
  if (!saved && !inTab) return null
  prepareApp?.()
  if (saved && await cacheEnabled()) {
    const storage = await openLocalLibrary(saved)
    if (stale()) return null
    if (saved.until <= Date.now()) return { expired: true }
    return { drive: null, user: saved.user, storage, until: saved.until }
  }
  const grants = (saved?.grants && await readSession(stamp, loginKey, saved.grants)) ||
    (inTab ? await readSession(stamp, loginKey) : null)
  let local
  if (grants && (!saved || navigator.onLine)) {
    try {
      const { drive, folder } = grants
      // Overlap local decryption with the network check only on a trusted
      // device. Never show this data until the live grant is verified.
      local = saved && openLocalLibrary(saved)
      const [user, library] = await Promise.all([drive.account(), local])
      if (stale()) return null
      if (saved && user.permissionId !== saved.user.permissionId) throw Error('서재와 같은 계정으로 로그인하세요.')
      const [storage] = await Promise.all([
        library ? library.verifyDrive(drive) : unlockStorage(drive, user),
        folder && drive.attachFolder(folder).catch(() => folder.close()),
      ])
      if (stale()) return null
      return { drive, user, storage: library || storage, until: saved?.until || 0 }
    } catch (error) {
      if (!saved || !temporary(error)) {
        grants.drive.close()
        grants.folder?.close()
        throw error
      }
    } finally {
      if (stale()) {
        grants.drive.close()
        grants.folder?.close()
      }
    }
  }
  grants?.drive.close()
  grants?.folder?.close()
  if (stale()) return null
  if (!saved || saved.until <= Date.now()) return { expired: true }
  forgetSession()
  return { drive: null, user: saved.user, storage: await (local || openLocalLibrary(saved)), until: saved.until }
}

// The shelf listens for connection changes. Neither a normal token timeout
// nor reconnecting should recreate the reader or discard unsynced changes.
export class LibrarySession extends EventTarget {
  constructor({ drive, user, storage, until = 0 }, stamp, lock) {
    super()
    this.drive = drive
    this.user = user
    this.storage = storage
    this.until = until
    this.stamp = stamp
    this.lock = lock
  }

  close() {
    this.closed = true
    clearTimeout(this.timer)
    this.drive?.close()
    this.connecting?.close()
  }

  check = () => {
    clearTimeout(this.timer)
    if (this.closed) return
    if (this.stamp !== logoutStamp()) return this.lock()
    const now = Date.now()
    if (this.until && this.until <= now) return this.lock(expired, true)
    if (this.drive && this.drive.expiresAt <= now) {
      if (!this.until) return this.lock(expired)
      this.drive.close()
      this.drive = null
      forgetSession()
      this.dispatchEvent(new Event('change'))
    }
    // Mobile browsers can suspend timers. Access also calls check on focus.
    const next = Math.min(this.drive?.expiresAt ?? Infinity, this.until || Infinity)
    this.timer = setTimeout(this.check, Math.min(day, next - now))
  }

  async start(remember = false) {
    const drive = this.drive
    if (drive) {
      drive.onExpired = rejected => {
        if (this.closed || this.drive !== drive) return
        if (rejected) this.lock(expired, true)
        else this.check()
      }
      drive.onGrantChange = () => this.save()
      await this.save(remember)
    }
    this.check()
  }

  async save(remember = false) {
    const drive = this.drive
    if (!drive?.token || this.closed) return
    if (Date.now() >= drive.expiresAt) return this.check()
    const grants = await rememberSession(drive, this.stamp, loginKey)
    if (!drive.token || this.closed || this.stamp !== logoutStamp()) return
    const until = remember ? Date.now() + deviceLifetime : this.until
    if (!until) return
    try {
      await this.storage.remember(this.stamp, this.user, until, grants)
      this.until = until
      this.warning = ''
    } catch {
      this.warning = '이 기기에 로그인 정보를 저장하지 못했어요. 브라우저 저장 공간을 확인하세요.'
    }
    this.dispatchEvent(new Event('change'))
  }

  // A trusted device may have started offline, or another tab may already
  // have refreshed the encrypted grants. Try those before asking Google.
  async restoreConnection(visible) {
    this.check()
    if (this.closed || this.drive || !this.until || !visible()) return
    const saved = await rememberedDevice(this.stamp)
    if (!saved || this.closed) return
    const grants = (saved.grants && await readSession(this.stamp, loginKey, saved.grants)) ||
      (hasSession() ? await readSession(this.stamp, loginKey) : null)
    const valid = () => !this.closed && !this.drive && this.until > Date.now() &&
      logoutStamp() === this.stamp && visible()
    if (!valid()) {
      grants?.drive.close()
      grants?.folder?.close()
      return
    }
    const drive = grants?.drive || await silentGrant(this.user.hint, valid)
    if (drive) await this.connect(drive, grants?.folder, false)
  }

  // Only a user action can open an interactive sign-in or extend device trust.
  async reconnect(remember = true) {
    this.check()
    if (this.closed || this.drive) return
    await prepareLogin()
    if (this.closed) return
    await this.connect(await authorize(this.user.hint), null, remember)
  }

  async connect(drive, folder, remember) {
    if (this.closed || this.drive) {
      folder?.close()
      return drive.close()
    }
    this.connecting = drive
    try {
      const user = await drive.account()
      if (user.permissionId !== this.user.permissionId) throw Error('서재와 같은 계정으로 로그인하세요.')
      await Promise.all([
        this.storage.verifyDrive(drive),
        folder && drive.attachFolder(folder).catch(() => folder.close()),
      ])
      this.check()
      if (this.closed) return drive.close()
      this.drive = drive
      this.user = user
      await this.start(remember)
    } catch (error) {
      folder?.close()
      drive.close()
      if (!this.closed && !temporary(error)) this.lock(error.message, true)
      throw error
    } finally {
      this.connecting = null
    }
  }
}
