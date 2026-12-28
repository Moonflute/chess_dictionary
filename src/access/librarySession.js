import { authorize, prepareLogin } from '../reader/drive.js'
import { loginKey, openLocalLibrary, rememberedDevice, unlockStorage } from '../reader/storage.js'
import { deviceLifetime } from './deviceSession.js'
import { forgetSession, hasSession, logoutStamp, readSession, rememberSession } from './tabSession.js'

export const expired = '인증이 만료됐습니다. 다시 로그인하세요.'
export const temporary = error => error instanceof TypeError || error.status >= 500 || error.status === 429
const day = 86400000

// A live Google grant is always checked online. A remembered library can
// also open locally after normal expiry or a temporary connection failure.
export async function resumeLibrary(stamp, stale) {
  const saved = await rememberedDevice(stamp)
  const inTab = hasSession()
  if (!saved && !inTab) return null
  const grants = (saved?.grants && await readSession(stamp, loginKey, saved.grants)) ||
    (inTab ? await readSession(stamp, loginKey) : null)
  if (grants && (!saved || navigator.onLine)) {
    try {
      const { drive, folder } = grants
      const user = await drive.account()
      if (stale()) return null
      if (folder) await drive.attachFolder(folder).catch(() => folder.close())
      if (stale()) return null
      const storage = await unlockStorage(drive, user)
      return { drive, user, storage, until: saved?.until || 0 }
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
  return { drive: null, user: saved.user, storage: await openLocalLibrary(saved), until: saved.until }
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

  // Invoked only from a user gesture. Supplying the previously verified
  // Google subject lets Google skip the account picker when possible.
  async reconnect() {
    this.check()
    if (this.closed || this.drive) return
    await prepareLogin()
    if (this.closed) return
    const drive = await authorize(this.user.hint)
    if (this.closed) return drive.close()
    this.connecting = drive
    try {
      const user = await drive.account()
      if (user.permissionId !== this.user.permissionId) throw Error('서재와 같은 계정으로 로그인하세요.')
      await this.storage.verifyDrive(drive)
      this.check()
      if (this.closed) return drive.close()
      this.drive = drive
      this.user = user
      await this.start(true)
    } catch (error) {
      drive.close()
      if (!this.closed && !temporary(error)) this.lock(error.message, true)
      throw error
    } finally {
      this.connecting = null
    }
  }
}
