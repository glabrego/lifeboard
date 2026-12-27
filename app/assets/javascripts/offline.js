// Keeps a copy of every page on the device and says how old it is.
// See docs/decisions/0010-offline-reading.md
const PAGES = "lifeboard-pages"
const ASSETS = "lifeboard-assets"
const STATE = "lifeboard-copy"
const TURNED_OFF = "lifeboard-copy-off"

const root = document.documentElement
const offline = root.hasAttribute("data-offline")
const available = "serviceWorker" in navigator && "caches" in window

const readState = () => JSON.parse(localStorage.getItem(STATE)) || { pages: {} }
const writeState = (state) => localStorage.setItem(STATE, JSON.stringify(state))
const turnedOff = () => localStorage.getItem(TURNED_OFF) !== null

let running
const update = () => (running ||= copyEverything().finally(() => { running = undefined }))

async function copyEverything() {
  const latest = await fetchOk("/offline").then((response) => response.json())
  const state = readState()
  const assets = await caches.open(ASSETS)
  const pages = await caches.open(PAGES)

  const kept = new Set((await assets.keys()).map((request) => new URL(request.url).pathname))
  for (const path of latest.assets.filter((path) => !kept.has(path))) {
    await assets.put(path, await fetchOk(path))
  }

  const changed = Object.keys(latest.pages).filter((path) => state.pages[path] !== latest.pages[path])
  if (changed.length) state.complete = false
  for (const [ index, path ] of changed.entries()) {
    progress(`Guardando a cópia: ${index + 1} de ${changed.length}`)
    await pages.put(path, await fetchOk(path))
    // Saved page by page, so an interrupted copy continues where it stopped.
    state.pages[path] = latest.pages[path]
    writeState(state)
  }

  // Old pages and assets only go away once everything new is in place.
  for (const path of Object.keys(state.pages).filter((path) => !(path in latest.pages))) {
    await pages.delete(path)
    delete state.pages[path]
  }
  for (const path of [ ...kept ].filter((path) => !latest.assets.includes(path))) await assets.delete(path)

  writeState({ ...state, complete: true, dataAsOf: latest.data_as_of })
  progress("")
  return changed.length
}

async function fetchOk(path) {
  const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(20000) })
  if (!response.ok || response.redirected) throw new Error(`${path}: ${response.status}`)
  return response
}

function progress(text) {
  document.querySelectorAll("[data-copy-progress]").forEach((element) => { element.textContent = text })
}

async function deleteCopy() {
  localStorage.setItem(TURNED_OFF, "")
  await running?.catch(() => {})
  localStorage.removeItem(STATE)
  await Promise.all([ caches.delete(PAGES), caches.delete(ASSETS) ])
  const registrations = await navigator.serviceWorker.getRegistrations()
  await Promise.all(registrations.map((registration) => registration.unregister()))
}

// An offline page is as recent as the last complete copy, even when the page
// itself hasn't changed since an earlier one.
function showAge() {
  const { complete, dataAsOf } = readState()
  if (!offline || !complete || !dataAsOf || new Date(dataAsOf) <= new Date(root.dataset.asOf)) return

  document.querySelectorAll("time[data-as-of]").forEach((element) => {
    element.dateTime = dataAsOf
    element.textContent = shortTime(dataAsOf)
  })
}

function shortTime(iso) {
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
}

async function showDevice() {
  const device = document.querySelector("[data-device]")
  if (!device) return

  const status = device.querySelector("[data-copy-status]")
  const remove = device.querySelector("[data-delete-copy]")
  const keep = device.querySelector("[data-keep-copy]")
  const { complete, dataAsOf, pages } = readState()
  const count = Object.keys(pages).length

  if (!available) {
    status.textContent = "Este navegador não guarda cópias neste endereço."
    return
  }
  remove.hidden = count === 0
  keep.hidden = !turnedOff() || offline
  if (count === 0) {
    status.textContent = turnedOff() ? "Nenhuma cópia guardada, porque você apagou." : "Nenhuma cópia guardada ainda."
  } else if (complete) {
    const { usage } = await navigator.storage.estimate()
    const size = (usage / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })
    status.textContent = `Completa, com ${count} páginas e dados de ${shortTime(dataAsOf)}. Ocupa ${size} MB.`
  } else {
    status.textContent = `Incompleta, com ${count} páginas. Continua na próxima vez que o Lifeboard abrir com conexão.`
  }

  remove.onclick = async () => {
    if (!confirm("Apagar a cópia deste aparelho? Sem internet, o Lifeboard não vai abrir aqui.")) return
    await deleteCopy()
    showDevice()
  }
  keep.onclick = async () => {
    localStorage.removeItem(TURNED_OFF)
    keep.hidden = true
    await start()
  }
}

// Reloads at most once a minute, so a failing server can't cause a loop.
function reload() {
  const last = Number(sessionStorage.getItem("lifeboard-reloaded"))
  if (Date.now() - last < 60000) return
  sessionStorage.setItem("lifeboard-reloaded", Date.now())
  location.reload()
}

async function refresh({ returning = false } = {}) {
  if (!available || turnedOff()) return
  try {
    const changes = await update()
    if (offline || (returning && changes)) reload()
  } catch {
    progress("")
  }
  showDevice()
}

async function start() {
  if (available && !turnedOff()) {
    await navigator.serviceWorker.register("/service-worker", { scope: "/" })
    navigator.storage?.persist?.()
  }
  await refresh()
}

showAge()
showDevice()
start()
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refresh({ returning: true })
})
window.addEventListener("online", () => refresh({ returning: true }))
