import { clientId, ownerDigest } from './owner.js'
import { openRecord, sealRecord } from './sealed.js'

export const deviceLifetime = 30 * 24 * 60 * 60 * 1000

// The device can unlock its own encrypted library. This never attests to
// Google identity or authorizes Drive requests. A changed owner/client,
// logout, or different local library invalidates the proof.
const binding = (stamp, owner, keyId) =>
  JSON.stringify(['device-v1', clientId, ownerDigest, stamp, owner, keyId])

export async function sealDevice(key, keyId, stamp, user, until, grants) {
  if (key.extractable !== false || !keyId || !user.permissionId) throw Error('기기 정보를 확인할 수 없습니다.')
  const proof = await sealRecord(key, binding(stamp, user.permissionId, keyId), {
    until, displayName: user.displayName, hint: user.hint,
  })
  return { key, proof, grants }
}

export async function openDevice(record, keyId, stamp, owner) {
  if (!record || record.key?.extractable !== false || !owner || !keyId) return null
  const { key, proof, grants } = record
  try {
    const { until, displayName, hint } = await openRecord(key, binding(stamp, owner, keyId), proof)
    const now = Date.now()
    if (!Number.isSafeInteger(until) || until <= now || until > now + deviceLifetime) return null
    return { key, keyId, grants, until, user: { permissionId: owner, displayName, hint } }
  } catch { return null }
}
