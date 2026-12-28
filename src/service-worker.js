// The build supplies the revision and URLs. All requests stay inside this Pages project.
const { revision, urls } = self.precache
const root = self.registration.scope
const prefix = 'chess-dictionary:' + root + ':'
const cacheName = prefix + revision
const assets = new Set(urls.map(path => new URL(path, root).href))
const pages = new Set(['','library.html','3d.html','update.html'].map(path=>root+path))
const versioned = url => url.startsWith(root) &&
  /^assets\/[\w.-]+-[\w-]{8}\.(?:js|mjs|css|bin|wasm)$/.test(url.slice(root.length))
const earlierCaches = async () => (await caches.keys()).filter(key=>key.startsWith(prefix) && key!==cacheName)

self.addEventListener('install', event => {
  // Immediately retire older releases that exposed the opening index.
  const requests = [...assets].map(url => new Request(url, { cache: 'reload' }))
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)).then(() => self.skipWaiting?.()))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = await earlierCaches()
    const legacy = self.clients.matchAll && (await Promise.all(old.map(key =>
      caches.match(root + 'data/openings.json', { cacheName: key })))).some(Boolean)
    const windows = self.clients.matchAll ? (await self.clients.matchAll({ type:'window',includeUncontrolled:true }))
      .filter(client=>client.url.startsWith(root)) : []
    // An open tab may not have imported the PDF reader yet. Keep only the
    // previous build's distinct, fingerprinted code until the next activation.
    const previous = windows.length && !legacy ? old.pop() : null
    if (previous) {
      const cache = await caches.open(previous)
      const discard = (await cache.keys()).filter(r=>!versioned(r.url) || assets.has(r.url))
      await Promise.all(discard.map(r=>cache.delete(r)))
    }
    await Promise.all(old.map(key => caches.delete(key)))
    await self.clients.claim()
    if (legacy) {
      // Replace any open pre-login version, including standalone PWA windows.
      await Promise.allSettled(windows.map(client => client.navigate(root)))
    }
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(root)) return
  const url = new URL(request.url)
  if (request.mode === 'navigate') url.search = ''
  const key = url.href === root + 'index.html' ? root : url.href
  if (!assets.has(key)) {
    if (versioned(key)) event.respondWith((async()=>{
      const previous = (await earlierCaches()).at(-1)
      const cached = previous && await caches.match(key,{ cacheName:previous }).catch(()=>null)
      return cached || fetch(request)
    })())
    return
  }
  event.respondWith((async () => {
    if (request.mode==='navigate' && pages.has(key)) {
      // Get a coherent entry point online, retaining the matching precached
      // HTML for a weak connection, an incomplete deployment or offline use.
      try {
        const latest = await fetch(request,{ cache:'no-store', signal:AbortSignal.timeout(4000) })
        if (latest.ok && latest.headers.get('Content-Type')?.includes('text/html')) return latest
      } catch { /* Use this worker's complete build below. */ }
    }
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
