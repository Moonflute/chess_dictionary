import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Drive, readScope } from '../src/reader/drive.js'
import { folderId, newLinks, readFolders, saveFolder, scanFolder } from '../src/reader/folders.js'

const root = '1MyBookFolder_ij-20'
const folder = { id: root, name: 'Books', mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false }
const pdf = { id: 'first', name: '테스트 책.pdf', mimeType: 'application/pdf', ownedByMe: true, shared: false,
  sha256Checksum: 'a'.repeat(64), size: '1500' }

test('only a folder ID or a genuine Google Drive folder link is used to construct the query', () => {
  for (const value of [root, 'https://drive.google.com/drive/folders/' + root,
    'https://drive.google.com/drive/u/2/folders/' + root + '?usp=sharing',
    'https://drive.google.com/open?id=' + root]) {
    assert.equal(folderId(' ' + value + ' '), root)
  }
  for (const value of ['root', 'bad id', 'https://drive.google.com/file/d/' + root + '/view',
    'https://other.example/drive/folders/' + root, 'https://drive.google.com/drive/folders/%27x']) {
    assert.throws(() => folderId(value))
  }
})

test('folder listings are private, paginated, and limited to the requested folder tree', async () => {
  const reader = new Drive('test', 60)
  const calls = []
  reader.request = async url => {
    const { pathname, searchParams } = new URL(url)
    if (pathname.endsWith(root)) return Response.json(folder)
    assert.equal(pathname, '/drive/v3/files')
    assert.equal(searchParams.get('spaces'), 'drive')
    const query = searchParams.get('q')
    assert.ok(query.includes('trashed = false'))
    assert.ok(query.includes("mimeType = 'application/pdf'"))
    const parent = query.match(/^'([\w-]+)' in parents/)[1]
    calls.push(parent)
    if (parent === root && !searchParams.has('pageToken')) {
      return Response.json({ files: [pdf, { ...folder, id: 'nested' },
        { ...folder, id: 'shared', shared: true }, { ...pdf, id: 'other', ownedByMe: false },
        { ...pdf, id: 'shortcut', mimeType: 'application/vnd.google-apps.shortcut' }], nextPageToken: 'next' })
    }
    if (parent === root) {
      assert.equal(searchParams.get('pageToken'), 'next')
      return Response.json({ files: [{ ...pdf, id: 'protected', capabilities: { canDownload: false } }] })
    }
    return Response.json({ files: [folder, { ...pdf, name: '다른 책.PDF', id: 'more', sha256Checksum: undefined }] })
  }
  const simple = await scanFolder(reader, root, false)
  assert.deepEqual(calls, [root, root])
  assert.equal(simple.folder.files.length, 1)
  assert.equal(simple.folder.files[0].name, '테스트 책')
  calls.length = 0
  const full = await scanFolder(reader, root, true)
  assert.deepEqual(calls, [root, root, 'nested'])
  assert.equal(full.folder.files.length, 2)
  assert.equal(full.folder.files.find(f => f.fileId === 'more').parent, 'nested')
  assert.equal(full.excluded, 3)
})

test('a shared root, cancellation or an incomplete listing cannot import a partial folder', async () => {
  const reader = new Drive('test', 60)
  reader.info = async () => ({ ...folder, shared: true })
  reader.request = () => assert.fail('shared folders cannot be listed')
  await assert.rejects(scanFolder(reader, root, true), /공유/)
  reader.info = async () => folder
  await assert.rejects(scanFolder(reader, root, true, AbortSignal.abort()), { name: 'AbortError' })
  reader.request = async () => Response.json({ files: [pdf], incompleteSearch: true })
  await assert.rejects(scanFolder(reader, root, true), /목록/)
})

test('a repeated scan respects file IDs, identical contents and existing book notes', () => {
  const record = { id: 'a'.repeat(64), fields: { 'memo:1': 'saved' } }
  const index = { files: [
    { fileId: 'known', hash: record.id },
    { fileId: 'new', hash: 'b'.repeat(64) },
    { fileId: 'copy', hash: 'b'.repeat(64) },
    { fileId: 'no-hash' },
  ] }
  const links = newLinks([record], [index, index])
  assert.deepEqual(links.map(link => link.fileId), ['new', 'no-hash'])
  assert.equal(newLinks([record, ...links], [index]).length, 0)
  assert.equal(record.fields['memo:1'], 'saved')
})

test('a single hidden folder index syncs across devices without downloading or copying PDFs', async () => {
  const scanned = await scanFolder({ info: async () => folder, files: async () => [pdf] }, root, false)
  const indexes = []
  let blob, downloads = 0
  const drive = {
    privateFiles: async () => indexes,
    savePrivate: async (tag, data, props) => {
      assert.equal(tag, 'pdf-folders-v1')
      blob = data
      indexes.push({ id: 'list', appProperties: props, version: '1' })
      return indexes[0]
    },
    replace: async (id, data) => {
      assert.equal(id, 'list')
      blob = data
      indexes[0].version = '2'
      return indexes[0]
    },
    download: async id => { downloads++; assert.equal(id, 'list'); return new Response(blob) },
  }
  await saveFolder(drive, scanned.folder)
  const saved = await readFolders(drive, [])
  assert.deepEqual(await readFolders(drive, saved), saved)
  assert.equal(downloads, 1)
  await saveFolder(drive, { ...scanned.folder, name: 'New name' })
  assert.equal((await readFolders(drive, saved))[0].name, 'New name')
  assert.equal(indexes.length, 1)
  assert.equal(downloads, 2)
})

test('the optional reading token is separate, owner-checked and discarded on logout', async t => {
  const drive = new Drive('regular', 3600)
  const old = globalThis.window
  t.after(() => { if (old) globalThis.window = old; else delete globalThis.window })
  let allowed = false
  globalThis.window = { google: { accounts: { oauth2: {
    initTokenClient(options) {
      assert.equal(options.scope, 'openid email ' + readScope)
      assert.equal(options.include_granted_scopes, false)
      return { requestAccessToken: () => options.callback(allowed
        ? { access_token: 'read', scope: options.scope, expires_in: 3600 }
        : { error: 'access_denied' }) }
    },
  } } } }
  await assert.rejects(drive.connectFolder(), /로그인/)
  drive.permissionId = 'owner'
  await assert.rejects(drive.connectFolder(), /권한/)
  allowed = true
  const auth = t.mock.method(Drive.prototype, 'account', async () => ({ permissionId: 'other' }))
  await assert.rejects(drive.connectFolder(), /같은 계정/)
  assert.equal(drive.folderReader, null)
  assert.equal(drive.token, 'regular')
  auth.mock.mockImplementation(async () => ({ permissionId: 'owner' }))
  const reader = await drive.connectFolder()
  assert.equal(reader.token, 'read')
  assert.equal(await drive.connectFolder(), reader)
  drive.close()
  assert.equal(reader.token, null)
  assert.equal(drive.folderReader, null)
})

test('check ownership, file type and folder membership again at download time', async () => {
  const reader = new Drive('read', 60)
  reader.download = () => assert.fail('do not download moved or shared files')
  for (const file of [{ ...pdf, shared: true }, { ...pdf, trashed: true }, { ...pdf, parents: ['elsewhere'] },
    { ...folder, parents: [root] }]) {
    reader.info = async () => file
    await assert.rejects(reader.downloadPdf('first', root))
  }
})
