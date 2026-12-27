// Shows the copy kept on the device when the server can't be reached.
// The copy itself is made by app/assets/javascripts/offline.js.
// See docs/decisions/0010-offline-reading.md
const PAGES = "lifeboard-pages"
const ASSETS = "lifeboard-assets"
const PATIENCE = 4000

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== "GET" || url.origin !== self.location.origin) return

  if (request.mode === "navigate") {
    event.respondWith(page(request, url))
  } else if (url.pathname.startsWith("/assets/") || [ "/icon.png", "/manifest" ].includes(url.pathname)) {
    event.respondWith(asset(request))
  }
})

async function page(request, url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PATIENCE)
  try {
    const response = await fetch(request, { signal: controller.signal })
    // The proxy answers with a 5xx when Lifeboard itself is down.
    if (response.status < 500) return response
    return (await copy(url)) || response
  } catch {
    return (await copy(url)) || nothingKept()
  } finally {
    clearTimeout(timer)
  }
}

async function copy(url) {
  const kept = await (await caches.open(PAGES)).match(url.pathname)
  if (!kept) return

  const html = (await kept.text()).replace("<html ", "<html data-offline ")
  const headers = { "content-type": "text/html; charset=utf-8" }
  const policy = kept.headers.get("content-security-policy")
  if (policy) headers["content-security-policy"] = policy
  return new Response(html, { headers })
}

async function asset(request) {
  return (await (await caches.open(ASSETS)).match(request.url)) || fetch(request)
}

function nothingKept() {
  const html = `<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Lifeboard</title>
    <body style="font:17px/1.5 system-ui;margin:2rem 1rem;max-width:34rem">
    <h1 style="font-size:1.4rem">Sem conexão com o Lifeboard</h1>
    <p>Esta página não está guardada neste aparelho. Confira a internet e o Tailscale e tente de novo.</p>
    <p><a href="/">Ir para o início</a></p>`
  return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } })
}
