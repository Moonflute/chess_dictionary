import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Drive, scope, appScope, readScope, authorize } from '../src/reader/drive.js'
import { localKey, openFile, openRecord, sealFile, sealRecord } from '../src/access/sealed.js'
import { installCatalog, loadCatalog } from '../src/access/catalogAccess.js'
import { verifyOwner } from '../src/access/owner.js'

test('an unregistered account cannot become owner even on the first visit', async () => {
  const stranger = { sub: 'someone', email: 'other@example.org', email_verified: true }
  for (const identity of [null, {}, stranger, { ...stranger, email_verified: false }]) {
    await assert.rejects(verifyOwner(identity), /등록한 Google 계정/)
  }
  const drive = new Drive('test', 60)
  const calls = []
  drive.request = async url => {
    calls.push(url)
    return Response.json(stranger)
  }
  await assert.rejects(drive.account(), /등록한 Google 계정/)
  assert.deepEqual(calls, ['https://openidconnect.googleapis.com/v1/userinfo'])
})

test('Google consent requests only identity, app files and app data and rejects partial Drive access', async t => {
  const prev = globalThis.window
  t.after(() => { if (prev) globalThis.window = prev; else delete globalThis.window })
  let grant
  globalThis.window = { google: { accounts: { oauth2: {
    initTokenClient(options) {
      assert.equal(options.include_granted_scopes, true)
      assert.deepEqual(options.scope.split(' '), ['openid', 'email', scope, appScope])
      return { requestAccessToken: () => options.callback({ access_token: 'test', expires_in: 60, scope: grant }) }
    },
  } } } }
  grant = scope
  await assert.rejects(authorize(), /권한/)
  grant = appScope
  await assert.rejects(authorize(), /권한/)
  grant = scope + ' ' + appScope
  const drive = await authorize()
  drive.permissionId = 'verified'
  assert.equal(drive.folderReader, null)
  drive.close()
  assert.equal(drive.token, null)
  assert.ok(drive.controller.signal.aborted)
  await assert.rejects(drive.list(), /만료/)
  grant += ' ' + readScope
  const returning = await authorize()
  assert.equal(returning.folderReader, null)
  returning.permissionId = 'verified'
  assert.equal(returning.folderReader, returning)
  returning.close()
  assert.equal(returning.folderReader, null)
})

test('Drive blocks shared snapshots, folders and third-party PDFs before content access', async () => {
  const drive = new Drive('test', 60)
  for (const file of [{ ownedByMe: true, shared: true }, { ownedByMe: false }, {}]) {
    drive.request = async url => {
      assert.ok(!url.includes('alt=media'))
      return Response.json({ ...file, files: [file] })
    }
    await assert.rejects(drive.list(), /공유/)
    await assert.rejects(drive.downloadPdf('file'), /공유/)
  }
})

test('an absent catalog requires provisioning and bad data never uploads', async () => {
  const drive = {
    privateFile: async () => null,
    savePrivate: () => assert.fail('must validate before uploading'),
  }
  assert.equal(await loadCatalog(drive), null)
  await assert.rejects(installCatalog(drive, new Blob(['bad'])), /Chess-Study/)
})

test('browser keys require private Drive data and local notes cannot be swapped', async () => {
  let saved
  const drive = {
    savePrivate: async (tag, data) => { saved = data; return { id: 'key-id' } },
    download: async id => { assert.equal(id, 'key-id'); return saved },
  }
  const { key, keyId } = await localKey(drive)
  assert.equal(key.extractable, false)
  const value = { text: '기보 메모' }
  const sealed = await sealRecord(key, 'book:1', value)
  const copy = await sealRecord(key, 'book:1', value)
  assert.notDeepEqual(sealed.iv, copy.iv)
  const nextLogin = await localKey(drive, keyId)
  assert.deepEqual(await openRecord(nextLogin.key, 'book:1', sealed), value)
  await assert.rejects(openRecord(key, 'book:2', sealed))
  new Uint8Array(sealed.data)[0] ^= 1
  await assert.rejects(openRecord(key, 'book:1', sealed))
})

test('encrypted PDFs survive a round trip and reject missing or reordered chunks', async () => {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const pdf = new Blob(['%PDF-', new Uint8Array(1024 * 1024), '%%EOF'])
  const file = await sealFile(key, 'doc', pdf)
  const actual = await openFile(key, 'doc', file)
  assert.deepEqual(await actual.arrayBuffer(), await pdf.arrayBuffer())
  await assert.rejects(openFile(key, 'other', file))
  await assert.rejects(openFile(key, 'doc', { chunks: file.chunks.slice(1) }))
  await assert.rejects(openFile(key, 'doc', { chunks: file.chunks.toReversed() }))
})
