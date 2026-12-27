// Keeps the application itself on the device, so it opens without waiting for
// the network. Data is in IndexedDB, not here. The build fills in the values.
// See docs/decisions/0011-data-on-the-device.md
const CACHE = `lifeboard-${__BUILD__}`
const FILES = __FILES__

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))
    await self.skipWaiting()
  })())
})

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((name) => name !== CACHE)
    await Promise.all(old.map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return

  if (request.mode === "navigate") event.respondWith(kept("/", request))
  else if (FILES.includes(url.pathname)) event.respondWith(kept(url.pathname, request))
})

async function kept(path, request) {
  return (await (await caches.open(CACHE)).match(path)) || fetch(request)
}
