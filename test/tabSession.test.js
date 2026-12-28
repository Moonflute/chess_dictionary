import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Drive } from '../src/reader/drive.js'
import { forgetSession, hasSession, logoutKey, logoutStamp, readSession, rememberSession } from '../src/access/tabSession.js'

function temporaryStorage(t, name) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name)
  const store = new Map()
  const value = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, data) => store.set(key, data),
    removeItem: key => store.delete(key),
  }
  Object.defineProperty(globalThis, name, { value, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original)
    else delete globalThis[name]
  })
  return store
}

const makeKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])

async function fixture(t) {
  const tab = temporaryStorage(t, 'sessionStorage')
  const shared = temporaryStorage(t, 'localStorage')
  const key = await makeKey()
  const drive = new Drive('private-grant', 3600)
  drive.permissionId = 'owner'
  const save = () => rememberSession(drive, '', () => key)
  const restore = () => readSession(logoutStamp(), () => key)
  return { tab, shared, drive, save, restore, key }
}

test('a tab can resume grants without persisting identity, trusting them or extending their lifetime', async t => {
  const { tab, shared, drive, save, restore } = await fixture(t)
  drive.reader = new Drive('folder-grant', 900, true)
  await save()
  assert.equal(shared.size, 0)
  assert.equal(hasSession(), true)
  assert.doesNotMatch([...tab.values()].join(''), /private-grant|folder-grant|owner/)
  const result = await restore()
  assert.equal(result.drive.token, drive.token)
  assert.equal(result.drive.expiresAt, drive.expiresAt)
  assert.equal(result.drive.permissionId, undefined)
  assert.equal(result.drive.folderReader, null)
  assert.equal(result.folder.token, drive.reader.token)
  assert.equal(result.folder.expiresAt, drive.reader.expiresAt)
  assert.equal(result.folder.permissionId, undefined)
  assert.equal(result.folder.folderReader, null)
  let now = drive.reader.expiresAt
  t.mock.method(Date, 'now', () => now)
  assert.equal((await restore()).folder, null)
  now = drive.expiresAt
  assert.equal(await restore(), null)
})

test('an invalid session or a logout in another tab prevents restoration, including a late write', async t => {
  const { tab, shared, save, restore, key } = await fixture(t)
  await save()
  assert.equal(await readSession('', makeKey), null)
  assert.equal(await readSession('', () => null), null)
  const [[id, raw]] = tab
  const corrupted = JSON.parse(raw)
  corrupted.data[0] ^= 1
  tab.set(id, JSON.stringify(corrupted))
  assert.equal(await restore(), null)
  tab.set(id, raw)
  shared.set(logoutKey, 'logged-out')
  assert.equal(await restore(), null)
  assert.equal(await readSession('', () => key), null)
  forgetSession()
  await save()
  assert.equal(hasSession(), false)
})

test('a restored folder grant must belong to the same verified Drive account', async () => {
  const drive = new Drive('primary', 60)
  drive.permissionId = 'owner'
  const reader = new Drive('reader', 60, true)
  reader.account = async () => ({ permissionId: 'someone-else' })
  await assert.rejects(drive.attachFolder(reader), /같은 계정/)
  assert.equal(reader.token, null)
  assert.equal(drive.folderReader, null)
  const valid = new Drive('reader', 60, true)
  valid.account = async () => ({ permissionId: 'owner' })
  const changes = []
  drive.onGrantChange = () => changes.push(drive.folderReader)
  await drive.attachFolder(valid)
  assert.equal(drive.folderReader, valid)
  valid.onExpired()
  assert.equal(valid.token, null)
  assert.deepEqual(changes, [valid, null])
})

test('failed or interrupted persistence never creates a login or breaks in-memory access', async t => {
  const { drive, save, restore } = await fixture(t)
  await rememberSession(drive, '', () => { throw Error('storage disabled') })
  assert.equal(drive.token, 'private-grant')
  assert.equal(hasSession(), false)
  const pending = save()
  drive.close()
  await pending
  assert.equal(await restore(), null)
  assert.equal(hasSession(), false)
})
