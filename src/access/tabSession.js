import { Drive } from '../reader/drive.js'
import { openRecord, sealRecord } from './sealed.js'
import { clientId } from './owner.js'

const tabKey = 'chess-dictionary:tab-session'
export const logoutKey = 'chess-dictionary:logout'

export function logoutStamp() {
  try { return localStorage.getItem(logoutKey) || '' }
  catch { return '' }
}

export function hasSession() {
  try { return !!sessionStorage.getItem(tabKey) }
  catch { return false }
}

export function forgetSession() {
  try { sessionStorage.removeItem(tabKey) }
  catch { /* Browser storage can be disabled. */ }
}

const binding = stamp => clientId + ':tab-v1:' + stamp
const grant = drive => ({ token:drive.token, expiresAt:drive.expiresAt, canReadFolders:drive.canReadFolders })

// Return the same encrypted grants for an opted-in device. The Google
// expiration is preserved in both copies, even when a tab is restored.
export async function rememberSession(drive,stamp,getKey) {
  const reader = drive.reader
  const token = drive.token
  try {
    const key = await getKey(true)
    if (!drive.token || !key || !drive.permissionId) return
    const { iv,data } = await sealRecord(key,binding(stamp),{
      main:grant(drive), folder:reader?.token ? grant(reader) : null,
    })
    if (token && drive.token===token && reader===drive.reader && stamp===logoutStamp() && Date.now()<drive.expiresAt) {
      try { sessionStorage.setItem(tabKey,JSON.stringify({ iv:[...iv],data:[...new Uint8Array(data)] })) }
      catch { /* Some browsers disable tab storage. */ }
      return { iv, data }
    }
  } catch { /* This browser can still use the live in-memory session. */ }
}

function restoreGrant(saved) {
  if (!saved || !Number.isSafeInteger(saved.expiresAt) || saved.expiresAt<=Date.now() ||
      typeof saved.token!=='string' || !saved.token) return null
  const drive = new Drive(saved.token,0,saved.canReadFolders===true)
  // Never convert the original lifetime into a new lifetime on refresh.
  drive.expiresAt = saved.expiresAt
  return drive
}

// The result is only a candidate. Access must still validate both grants with
// Google and obtain the owner's Drive key before showing any private content.
export async function readSession(stamp,getKey,encrypted) {
  const key = await getKey()
  if (!key) return null
  try {
    const { iv,data } = encrypted || JSON.parse(sessionStorage.getItem(tabKey))
    const record = await openRecord(key,binding(stamp),{ iv:new Uint8Array(iv),data:new Uint8Array(data) })
    const drive = restoreGrant(record.main)
    if (!drive || stamp!==logoutStamp()) return null
    return { drive, folder:restoreGrant(record.folder) }
  } catch { return null }
}
