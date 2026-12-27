// Keeps the application itself on the device, so it opens without waiting for
// the network. Data is in IndexedDB, not here, and the images of the log are
// downloaded by web/src/lib/images.ts. The build fills in the values.
// See docs/decisions/0011-data-on-the-device.md
const CACHE = `lifeboard-${__BUILD__}`
const FILES = __FILES__
const IMAGES = "lifeboard-images"

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))
    await self.skipWaiting()
  })())
})

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter((name) => name !== CACHE && name !== IMAGES)
    await Promise.all(old.map((name) => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return

  // Only what the page asks to draw: downloads for the copy go to the server.
  if (url.pathname.startsWith("/api/v1/images/") && request.destination === "image") {
    event.respondWith(kept(IMAGES, url.pathname, request))
  }
  if (url.pathname.startsWith("/api/")) return

  if (request.mode === "navigate") event.respondWith(kept(CACHE, "/", request))
  else if (FILES.includes(url.pathname)) event.respondWith(kept(CACHE, url.pathname, request))
})

async function kept(name, path, request) {
  return (await caches.match(path, { cacheName: name })) || fetch(request)
}
