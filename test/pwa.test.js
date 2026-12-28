import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { Resvg } from '@resvg/resvg-js'

const scope = 'https://moonflute.github.io/chess_dictionary/'
const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))

test('the installed app launches and stays inside its Pages project', () => {
  const url = new URL('manifest.webmanifest', scope)
  assert.equal(new URL(manifest.id, url.origin).href, scope)
  assert.equal(new URL(manifest.start_url, url).href, scope)
  assert.equal(new URL(manifest.scope, url).href, scope)
  assert.equal(manifest.display, 'standalone')
  const html = readFileSync('index.html', 'utf8')
  assert.ok(html.includes('href="%BASE_URL%manifest.webmanifest"'))
  assert.ok(html.includes('href="%BASE_URL%icons/apple-touch-icon.png"'))
})

test('the opaque launcher icons have the advertised sizes and a mask-safe knight', () => {
  function checkIcon(path, size, maskable) {
    const png = readFileSync('public/' + path)
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
    const image = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
      width="${size}" height="${size}"><image width="${size}" height="${size}"
      xlink:href="data:image/png;base64,${png.toString('base64')}"/></svg>`).render()
    const pixels = image.pixels
    assert.equal('#' + pixels.subarray(0, 3).toString('hex'), manifest.background_color)
    let ink = 0
    for (let i = 0; i < size * size; i++) {
      assert.equal(pixels[i * 4 + 3], 255)
      if (pixels[i * 4] >= 150) continue
      ink++
      if (maskable) {
        const center = (size - 1) / 2
        assert.ok(Math.hypot(i % size - center, Math.floor(i / size) - center) <= 0.4 * size)
      }
    }
    assert.ok(ink > size * size * 0.1)
  }
  for (const [purpose, size] of [['any', 192], ['any', 512], ['maskable', 512]]) {
    const icon = manifest.icons.find(i => i.purpose === purpose && i.sizes === size + 'x' + size)
    assert.equal(icon.type, 'image/png')
    checkIcon(icon.src, size, purpose === 'maskable')
  }
  checkIcon('icons/apple-touch-icon.png', 180, false)
})

function worker(caches, urls = ['./', 'assets/code.js'], clients = {}, fetch = async () => { throw Error('offline') }) {
  const handlers = {}
  const self = {
    registration: { scope }, clients: { claim: async () => {}, ...clients },
    precache: { revision: 'current', urls },
    addEventListener(name, fn) { handlers[name] = fn },
  }
  runInNewContext(readFileSync('src/service-worker.js', 'utf8'), {
    self, caches, Request, URL, fetch, AbortSignal,
  })
  return (name, request) => {
    let result
    const capture = promise => { result = promise }
    handlers[name]({ waitUntil: capture, respondWith: capture, request })
    return result
  }
}

test('offline shell cache excludes learning data, Drive and other Pages projects', async () => {
  const entries = new Set()
  const deleted = []
  const prefix = 'chess-dictionary:' + scope + ':'
  const dispatch = worker({
    open: async name => {
      assert.equal(name, prefix + 'current')
      return { addAll: async requests => requests.forEach(r => entries.add(r.url)) }
    },
    keys: async () => [prefix + 'old', prefix + 'current', 'other-project'],
    delete: async key => deleted.push(key),
    match: async (key, options) => {
      assert.equal(options.cacheName, prefix + 'current')
      return entries.has(key) ? key : undefined
    },
  })
  await dispatch('install')
  await dispatch('activate')
  assert.deepEqual(deleted, [prefix + 'old'])
  for (const path of ['', '?launch=home', 'index.html', 'assets/code.js']) {
    const request = { method: 'GET', mode: 'navigate', url: scope + path }
    assert.equal(await dispatch('fetch', request), scope + (path.includes('/') ? path : ''))
  }
  for (const url of ['https://moonflute.github.io/', 'https://www.googleapis.com/drive/v3/files',
    scope + 'data/openings.json', scope + 'Chess-Study.chess', scope + 'examples/italian.pdf']) {
    assert.equal(dispatch('fetch', new Request(url)), undefined)
  }
  assert.equal(dispatch('fetch', new Request(scope, { method: 'POST' })), undefined)
})

test('installing the lock over the old public cache sends legacy windows back to login', async () => {
  const legacy = 'chess-dictionary:' + scope + ':legacy'
  const navigated = []
  const dispatch = worker({
    keys: async () => [legacy, 'other-project'],
    match: async (url, options) => url === scope + 'data/openings.json' && options.cacheName === legacy,
    delete: async key => assert.equal(key, legacy),
  }, undefined, {
    matchAll: async () => [
      { url: scope + '3d.html', navigate: url => navigated.push(url) },
      { url: 'https://moonflute.github.io/', navigate: () => assert.fail('wrong project') },
    ],
  })
  await dispatch('activate')
  assert.deepEqual(navigated, [scope])
})

test('the 3D link bypasses older home caches and opens offline after updating', async () => {
  const request = { method: 'GET', mode: 'navigate', url: scope + '3d.html' }
  const caches = { match: async key => key }
  assert.equal(worker(caches)('fetch', request), undefined)
  const updated = worker(caches, ['./', '3d.html'])
  assert.equal(await updated('fetch', request), request.url)
})

test('navigation gets the latest HTML and falls back to the installed release if unavailable', async () => {
  const request = { method: 'GET', mode: 'navigate', url: scope + 'update.html?v=5' }
  const caches = { match: async key => key }
  assert.equal(worker(caches)('fetch', request), undefined)
  const urls = ['./', 'library.html', '3d.html', 'update.html']
  const latest = new Response('latest', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  let response = latest
  const calls = []
  const updated = worker(caches, urls, {}, async (req, options) => {
    calls.push([req.url, options.cache])
    return response
  })
  for (const path of [...urls.slice(1), '', 'index.html']) {
    const url = scope + path + '?v=5'
    assert.equal(await updated('fetch', { ...request, url }), latest)
    assert.deepEqual(calls.pop(), [url, 'no-store'])
  }
  for (response of [new Response('missing', { status: 404 }), new Response('not html')]) {
    assert.equal(await updated('fetch', request), scope + 'update.html')
  }
  assert.equal(await worker(caches, urls)('fetch', request), scope + 'update.html')
})

test('an open reader can still import the previous PDF code after a deployment', async () => {
  const prefix = 'chess-dictionary:' + scope + ':'
  const pdf = scope + 'assets/pdf-BMRKE01D.js'
  const cache = new Set([scope, pdf, scope + 'assets/unchanged-12345678.js',
    scope + 'assets/book-12345678.pdf', scope + 'assets/unversioned.js', scope + 'library.html'])
  const keys = new Set([prefix + 'older', prefix + 'old', prefix + 'current', 'different-app'])
  const dispatch = worker({
    keys: async () => [...keys],
    delete: async name => keys.delete(name),
    open: async name => {
      assert.equal(name, prefix + 'old')
      return {
        keys: async () => [...cache].map(url => new Request(url)),
        delete: async request => cache.delete(request.url),
      }
    },
    match: async (url, { cacheName }) => cacheName === prefix + 'old' && cache.has(url) ? url : undefined,
  }, ['./', 'assets/unchanged-12345678.js', 'assets/pdf-87654321.js'], {
    matchAll: async () => [{ url: scope + 'library.html#reader' }],
  })
  await dispatch('activate')
  assert.deepEqual([...keys], [prefix + 'old', prefix + 'current', 'different-app'])
  assert.deepEqual([...cache], [pdf])
  assert.equal(await dispatch('fetch', new Request(pdf)), pdf)
  assert.equal(dispatch('fetch', new Request(scope + 'assets/book-12345678.pdf')), undefined)
  assert.equal(dispatch('fetch', new Request('https://example.org/assets/pdf-BMRKE01D.js')), undefined)
})

test('an incomplete download rejects installation and leaves the active release untouched', async () => {
  const dispatch = worker({
    open: async () => ({ addAll: async () => { throw Error('interrupted') } }),
    delete: () => assert.fail('must not remove the active release during installation'),
  })
  await assert.rejects(dispatch('install'), /interrupted/)
})
