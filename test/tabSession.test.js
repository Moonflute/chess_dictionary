import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorize, Drive, scope, appScope, readScope } from '../src/reader/drive.js'
import { forgetSession, hasSession, logoutKey, logoutStamp, readSession, rememberSession } from '../src/access/tabSession.js'
import { deviceLifetime, openDevice, sealDevice } from '../src/access/deviceSession.js'
import { LibrarySession } from '../src/access/librarySession.js'
import { Shelf } from '../src/reader/shelf.js'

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

test('a remembered library is bound to the owner, vault, browser logout and a fixed 30-day deadline', async t => {
  const { key, save, drive } = await fixture(t)
  const user = { permissionId: 'owner', displayName: 'Private name', hint: 'verified-subject' }
  const until = Date.now() + deviceLifetime
  const record = structuredClone(await sealDevice(key, 'vault-id', '', user, until, await save()))
  const restore = () => openDevice(record, 'vault-id', '', user.permissionId)
  forgetSession()
  assert.equal(hasSession(), false)
  assert.equal(record.key.extractable, false)
  assert.doesNotMatch(JSON.stringify(record), /private-grant|Private name|verified-subject/)
  const device = await restore()
  assert.deepEqual(device.user, user)
  const restored = await readSession('', () => key, device.grants)
  assert.equal(restored.drive.token, drive.token)
  assert.equal(restored.drive.permissionId, undefined)
  assert.equal(restored.drive.expiresAt, drive.expiresAt)
  assert.equal(await openDevice(record, 'vault-id', 'other-stamp', 'owner'), null)
  assert.equal(await openDevice(record, 'another-vault', '', 'owner'), null)
  assert.equal(await openDevice(record, 'vault-id', '', 'someone-else'), null)
  const now = t.mock.method(Date, 'now', () => drive.expiresAt)
  assert.equal(await readSession('', () => key, device.grants), null)
  assert.equal((await restore()).until, until)
  now.mock.mockImplementation(() => until)
  assert.equal(await restore(), null)
  now.mock.mockImplementation(() => until - 1000)
  new Uint8Array(record.proof.data)[0] ^= 1
  assert.equal(await restore(), null)
})

test('an opted-in reader becomes local on timeout and locks on device expiry', async t => {
  const { drive } = await fixture(t)
  const saved = []
  const storage = { books: [], saveBook: async book => saved.push(book) }
  const until = Date.now() + deviceLifetime
  const locks = []
  const session = new LibrarySession({ drive, storage, until, user: {} }, '', (...args) => locks.push(args))
  t.after(() => session.close())
  const shelf = new Shelf(session)
  session.addEventListener('change', shelf.sessionChanged)
  const reader = { id: 'book', file: new Blob(['book']) }
  shelf.set({ reader, books: [{ id: 'book', fields: {} }] })
  const now = t.mock.method(Date, 'now', () => drive.expiresAt)
  session.check()
  assert.equal(locks.length, 0)
  assert.equal(drive.token, null)
  assert.equal(shelf.state.connected, false)
  assert.equal(shelf.state.reader, reader)
  shelf.change('book', { 'memo:1': 'pending' })
  assert.equal(saved.at(-1).fields['memo:1'].value, 'pending')
  assert.deepEqual(shelf.dirty(), ['book'])
  await shelf.sync()
  assert.equal(shelf.state.syncing, false)
  now.mock.mockImplementation(() => until)
  session.check()
  assert.match(locks[0][0], /만료/)
  assert.equal(locks[0][1], true)
})

test('default tab expiration still locks and an explicit Google rejection invalidates remembered access', async t => {
  const { drive } = await fixture(t)
  const locks = []
  const lock = (...args) => locks.push(args)
  const ordinary = new LibrarySession({ drive, user: {} }, '', lock)
  drive.expiresAt = Date.now()
  ordinary.check()
  assert.match(locks[0][0], /만료/)
  ordinary.close()

  const trusted = new LibrarySession({
    drive: new Drive('short-lived-token', 3600), user: {}, until: Date.now() + deviceLifetime,
    storage: { remember: async () => {} },
  }, '', lock)
  t.after(() => trusted.close())
  await trusted.start()
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  await assert.rejects(trusted.drive.list(), /만료/)
  assert.equal(locks[1][1], true)
})

test('automatic authorization asks only for existing consent for the previously verified account', async t => {
  const original = globalThis.window
  t.after(() => { if (original) globalThis.window = original; else delete globalThis.window })
  let allowed = false
  globalThis.window = { google: { accounts: { oauth2: {
    initTokenClient(options) {
      assert.equal(options.login_hint, 'verified-subject')
      assert.equal(options.scope, ['openid', 'email', scope, appScope].join(' '))
      assert.equal(options.include_granted_scopes, true)
      return { requestAccessToken({ prompt }) {
        assert.equal(prompt, 'none')
        if (!allowed) return options.callback({ error: 'interaction_required' })
        options.callback({ access_token: 'fresh', expires_in: 60, scope: options.scope + ' ' + readScope })
      } }
    },
  } } } }
  await assert.rejects(authorize('verified-subject', { silent:true }))
  allowed = true
  const drive = await authorize('verified-subject', { silent:true })
  assert.equal(drive.token, 'fresh')
  assert.equal(drive.canReadFolders, true)
  assert.equal(drive.folderReader, null)
  drive.close()
})

test('one automatic attempt per library visit, shared by concurrent callers, never during offline reading', async () => {
  let visible = false, finish, attempts = 0
  const shelf = new Shelf({
    user: {}, storage: { books: [] }, until: Date.now() + 60000,
    restoreConnection() {
      attempts++
      return new Promise(resolve => { finish = resolve })
    },
  })
  shelf.canRestore = () => visible && shelf.inLibrary
  const leave = shelf.visitLibrary()
  assert.equal(attempts, 0)
  visible = true
  const restoring = shelf.refreshLibrary()
  shelf.refreshLibrary()
  const book = shelf.connectDrive('book')
  assert.equal(attempts, 1)
  assert.ok(shelf.state.connecting)
  finish()
  await Promise.all([restoring, book])
  assert.equal(shelf.state.connecting, false)
  assert.equal(shelf.state.error, '')
  shelf.refreshLibrary()
  leave()
  shelf.refreshLibrary()
  assert.equal(attempts, 1)
  shelf.visitLibrary()
  assert.equal(attempts, 2)
  finish()
  await shelf.connection
})

test('automatic reconnection verifies the same vault, respects logout and does not renew the trust deadline', async t => {
  const { drive } = await fixture(t)
  let verified = false
  const until = Date.now() + 60000
  const locks = []
  const session = new LibrarySession({
    user: { permissionId:'owner' }, until,
    storage: {
      async verifyDrive() { assert.equal(session.drive, undefined); verified = true },
      async remember(stamp, user, expiry) { assert.equal(expiry, until) },
    },
  }, '', (...args) => locks.push(args))
  t.after(() => session.close())
  drive.account = async () => ({ permissionId:'owner' })
  await session.connect(drive, null, false)
  assert.equal(verified, true)
  assert.equal(session.drive, drive)
  assert.equal(session.until, until)
  assert.deepEqual(locks, [])
  session.close()
  const late = new Drive('late',60)
  await session.connect(late, null, false)
  assert.equal(late.token, null)
})

test('early renewal checks the owner and vault before replacing the live token without interrupting reads', async t => {
  const { drive } = await fixture(t)
  const until = Date.now() + deviceLifetime
  const user = { permissionId:'owner', hint:'subject' }
  const locks = []
  const session = new LibrarySession({ drive, until, user, storage: {
    async verifyDrive(candidate) {
      assert.equal(candidate.token, 'renewed')
      assert.equal(drive.token, 'private-grant')
    },
    async remember(stamp, profile, deadline) { assert.equal(deadline, until) },
  } }, '', message => locks.push(message))
  t.after(() => session.close())
  await session.start()
  const controller = drive.controller
  drive.versions.set('file', '1')
  let now = drive.expiresAt - 6 * 60000
  t.mock.method(Date, 'now', () => now)
  assert.equal(session.renewalDue, false)
  now += 60000
  assert.equal(session.renewalDue, true)
  const renewed = new Drive('renewed', 3600, true)
  renewed.account = async () => { renewed.permissionId = 'owner'; return user }
  await session.connect(renewed, null, false, drive)
  assert.equal(session.drive, drive)
  assert.equal(drive.token, 'renewed')
  assert.equal(drive.folderReader, drive)
  assert.equal(drive.controller, controller)
  assert.equal(controller.signal.aborted, false)
  assert.equal(drive.versions.get('file'), '1')
  assert.equal(session.renewalDue, false)
  assert.equal(session.until, until)
  assert.equal(renewed.token, null)
  const other = new Drive('wrong-user', 3600)
  other.account = async () => ({ permissionId:'different' })
  await assert.rejects(session.connect(other, null, false, drive), /같은 계정/)
  assert.equal(locks.length, 1)
  assert.equal(other.token, null)
  assert.equal(drive.token, 'renewed')
})

test('a delayed 401 for an old grant retries a read but cannot revoke its replacement or replay a write', async t => {
  const { drive } = await fixture(t)
  drive.onExpired = () => assert.fail('new grant is still valid')
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, { headers, method }) => {
    calls.push([headers.Authorization, method])
    if (headers.Authorization === 'Bearer private-grant') return new Response(null, {status:401})
    return new Response()
  })
  const read = drive.request('file')
  const write = drive.request('file', { method:'POST' })
  drive.renew(Object.assign(new Drive('new', 3600), { permissionId:'owner' }))
  assert.equal((await read).status, 200)
  await assert.rejects(write, {status:401})
  assert.deepEqual(calls, [
    ['Bearer private-grant', undefined], ['Bearer private-grant', 'POST'], ['Bearer new', undefined],
  ])
})

test('renewal backs off on network errors and waits for an explicit Drive gesture after popup blocking', async t => {
  let visible = false, now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const attempts = []
  const drive = new Drive('live', 300)
  const session = {
    user:{}, storage:{books:[]}, until:now + deviceLifetime, drive, renewalDue:true,
    async restoreConnection(canRestore, gesture) {
      attempts.push(gesture)
      if (attempts.length === 1) throw new TypeError('network down')
      if (!gesture) throw Object.assign(Error('blocked'), {popupBlocked:true})
      this.renewalDue = false
    },
  }
  const shelf = new Shelf(session)
  shelf.canRestore = () => visible
  await shelf.maintainConnection()
  assert.equal(attempts.length, 0)
  visible = true
  await shelf.maintainConnection()
  await shelf.maintainConnection()
  assert.deepEqual(attempts, [false])
  now += 60000
  await shelf.maintainConnection()
  now += 60000
  await shelf.maintainConnection()
  assert.deepEqual(attempts, [false, false])
  assert.equal(shelf.state.connected, true)
  assert.equal(shelf.state.popupBlocked, true)
  await shelf.maintainConnection(true)
  assert.deepEqual(attempts, [false, false, true])
  assert.equal(shelf.state.popupBlocked, false)
  assert.equal(shelf.state.connecting, false)
})
