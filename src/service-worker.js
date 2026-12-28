// The build supplies the revision and URLs. All requests stay inside this Pages project.
const { revision, urls } = self.precache
const root = self.registration.scope
const prefix = 'chess-dictionary:' + root + ':'
const cacheName = prefix + revision
const assets = new Set(urls.map(path => new URL(path, root).href))

self.addEventListener('install', event => {
  // Immediately retire older releases that exposed the opening index.
  const requests = [...assets].map(url => new Request(url, { cache: 'reload' }))
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)).then(() => self.skipWaiting?.()))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName)
    const legacy = self.clients.matchAll && (await Promise.all(old.map(key =>
      caches.match(root + 'data/openings.json', { cacheName: key })))).some(Boolean)
    await Promise.all(old.map(key => caches.delete(key)))
    await self.clients.claim()
    if (legacy) {
      // Replace any open pre-login version, including standalone PWA windows.
      const windows = await self.clients.matchAll({ type: 'window' })
      await Promise.allSettled(windows.filter(client => client.url.startsWith(root))
        .map(client => client.navigate(root)))
    }
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(root)) return
  const url = new URL(request.url)
  if (request.mode === 'navigate') url.search = ''
  const key = url.href === root + 'index.html' ? root : url.href
  if (!assets.has(key)) return
  event.respondWith((async () => {
    const cached = await caches.match(key, { cacheName }).catch(() => null)
    if (cached) return cached
    // A browser may evict cached resources under storage pressure.
    const response = await fetch(request)
    if (response.ok) {
      const copy = response.clone()
      await caches.open(cacheName).then(cache => cache.put(key, copy)).catch(() => {})
    }
    return response
  })())
})
