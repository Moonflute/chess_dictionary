// Google web client IDs are public. Do not include an OAuth client secret or
// an owner's email address here. The actual data resides behind Drive's ACL.
export const clientId = '817351193565-5tog0smevikebmgcfcok6ntrq90u15ga.apps.googleusercontent.com'
export const ownerDigest = 'bd46c8eb23414da86dd521f52f86104b93c1fbfa3fa71fc7e89cd5a200f36ff9'

export async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}

export async function verifyOwner(identity) {
  if (!identity?.sub || identity.email_verified !== true || typeof identity.email !== 'string' ||
    await digest(new TextEncoder().encode(identity.email.trim().toLowerCase())) !== ownerDigest) {
    throw Error('이 계정으로는 서재를 열 수 없습니다. 등록한 Google 계정을 선택하세요.')
  }
}
