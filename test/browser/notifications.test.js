// Gets notifications through a made-up push service. No browser here can receive
// a real one, so what the system does with it is only tried in Chromium.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, OWNER, PORT, serve, stop, URL } from "./support.js"

const PUSH = `http://127.0.0.1:${PORT + 300}`
env.LIFEBOARD_PUSH_URL = PUSH
const stdio = process.env.DEBUG_SERVER ? "inherit" : "ignore"
const service = spawn("bundle", [ "exec", "ruby", "test/support/fake_push.rb", String(PORT + 300) ], { stdio })
after(() => service.kill("SIGKILL"))

const received = async () => (await fetch(`${PUSH}/received`)).json()
const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})

async function assistant(method, path, body) {
  const headers = { Authorization: `Bearer ${readFileSync(join(dir, "access"), "utf8")}`, "Content-Type": "application/json" }
  const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.status === 201 ? (await response.json()).id : undefined
}
const write = (text, more = {}) => assistant("POST", "messages", { channel: "notas", text, ...more })
// More than the server waits before it sends one.
const enoughTime = () => new Promise((resolve) => setTimeout(resolve, 8000))

// The part of the system: it asks for permission and keeps the subscription.
// What it answers is chosen in the test, and is there after opening again.
function madeUpSystem() {
  const read = (name) => JSON.parse(localStorage.getItem(`system-${name}`))
  const keep = (name, value) => localStorage.setItem(`system-${name}`, JSON.stringify(value))
  const subscription = () => {
    const given = read("subscription")
    return given && { endpoint: given.endpoint, toJSON: () => ({ endpoint: given.endpoint, keys: { p256dh: given.p256dh, auth: given.auth } }), unsubscribe: async () => { keep("subscription", null); return true } }
  }
  const pushManager = {
    getSubscription: async () => subscription(),
    subscribe: async ({ applicationServerKey }) => {
      if (applicationServerKey.length !== 65) throw new Error("Not a key")
      if (!subscription()) keep("subscription", await newDevice())
      return subscription()
    }
  }
  Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { configurable: true, get: () => pushManager })
  window.PushManager ??= class {}
  window.Notification = class {
    static get permission() { return read("permission") ?? "default" }
    static async requestPermission() {
      if (!navigator.userActivation?.isActive) throw new Error("Only after a tap")
      if (Notification.permission === "default") keep("permission", read("answer") ?? "granted")
      return Notification.permission
    }
  }
  // Leaving the application and coming back.
  let hidden = false
  Object.defineProperty(document, "hidden", { get: () => hidden })
  window.leaveApp = (left) => { hidden = left; document.dispatchEvent(new Event("visibilitychange")) }
}

const shots = process.env.SHOTS
const shoot = async (page, name) => {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  for (const colorScheme of [ "light", "dark" ]) {
    await page.emulateMedia({ colorScheme })
    await page.screenshot({ path: join(shots, `${name}-${colorScheme}.png`) })
  }
}

for (const type of [ chromium, webkit ]) {
  test(`gets notifications in ${type.name()}`, { timeout: 240000 }, async () => {
    await eventually(async () => (await fetch(`${PUSH}/received`)).ok, 30000)
    await serve()
    await run("chat:channel[notas,Notas]")
    await run("chat:channel[blog,Blog]")
    await run(`chat:access[${join(dir, "access")}]`)
    const browser = await type.launch()
    const phone = { viewport: { width: 390, height: 844 }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", hasTouch: true, isMobile: true }
    try {
      const before = (await received()).length
      const news = async () => (await received()).slice(before)
      let devices = 0
      const context = await browser.newContext(phone)
      await context.exposeFunction("newDevice", async () => (await fetch(`${PUSH}/devices/${type.name()}-${devices += 1}`, { method: "POST" })).json())
      await context.addInitScript(madeUpSystem)
      const page = await context.newPage()
      const errors = errorsIn(page)
      const section = page.locator("section", { has: page.getByRole("heading", { name: "Notificações" }) })

      // Nothing before he asks for it.
      await page.goto(`${URL}/aparelho`)
      await section.getByText("Desligadas neste aparelho.").waitFor()
      await section.scrollIntoViewIfNeeded()
      await shoot(page, `${type.name()}-off`)
      assert.equal(devices, 0)
      await section.getByRole("button", { name: "Ligar neste aparelho" }).click()
      await section.getByText("Ligadas neste aparelho.").waitFor()
      assert.equal(devices, 1)
      await section.evaluate((element) => element.scrollIntoView())
      await shoot(page, `${type.name()}-on`)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

      // Each channel has a switch, which is kept in the server.
      const blog = section.getByRole("switch", { name: "Blog" })
      assert.ok(await blog.isChecked() && await section.getByRole("switch", { name: "Notas" }).isChecked())
      const { height } = await section.locator("label", { hasText: "Blog" }).boundingBox()
      assert.ok(height >= 44, `${height}`)
      await blog.click()
      await eventually(async () => await blog.isEnabled())
      await page.reload()
      await blog.waitFor()
      assert.equal(await blog.isChecked(), false)

      await write("Silencioso", { channel: "blog" })
      await write("**Bom dia**, faltam [duas tarefas](https://example.com)")
      await eventually(async () => (await news()).length === 1)
      const { id } = await page.evaluate(async () => (await (await fetch("/api/v1/changes")).json()).collections.channels.saved.find(({ name }) => name === "Notas"))
      assert.deepEqual(await news(), [ { device: `${type.name()}-1`, title: "Notas", body: "Bom dia, faltam duas tarefas", path: `/conversas/${id}`, tag: `channel-${id}` } ])

      // The tap, with Lifeboard open on another screen: it goes there without loading again.
      const tap = () => page.evaluate((open) => { navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { open } })) }, `/conversas/${id}`)
      await page.evaluate(() => { window.sameVisit = true })
      await tap()
      await page.getByRole("heading", { name: "Notas" }).waitFor()
      assert.deepEqual([ new globalThis.URL(page.url()).pathname, await page.evaluate(() => window.sameVisit) ], [ `/conversas/${id}`, true ])

      // With a new version waiting, it opens in the new version.
      await page.goto(`${URL}/aparelho`)
      await blog.waitFor()
      await page.evaluate(() => {
        window.sameVisit = true
        navigator.serviceWorker.dispatchEvent(new Event("controllerchange"))
      })
      await tap()
      await page.getByRole("heading", { name: "Notas" }).waitFor()
      assert.equal(await page.evaluate(() => window.sameVisit), undefined)

      // An answer he sees until the end isn't told.
      await assistant("PATCH", "channels/notas", { working: true })
      const seen = await write("Anot", { writing: true })
      await page.getByText("Anot", { exact: true }).waitFor()
      await assistant("PATCH", `messages/${seen}`, { text: "Anotado e visto", writing: false })
      await assistant("PATCH", "channels/notas", { working: false })
      await page.getByText("Anotado e visto").waitFor()
      await enoughTime()
      assert.equal((await news()).length, 1)

      // One he left in the middle is.
      await assistant("PATCH", "channels/notas", { working: true })
      const missed = await write("Procur", { writing: true })
      await page.getByText("Procur", { exact: true }).waitFor()
      await page.waitForTimeout(500)
      await page.evaluate(() => leaveApp(true))
      await assistant("PATCH", `messages/${missed}`, { text: "Procurei e achei", writing: false })
      await assistant("PATCH", "channels/notas", { working: false })
      await eventually(async () => (await news()).length === 2)
      assert.equal((await news())[1].body, "Procurei e achei")

      // Back in time, he sees it here instead.
      await write("Chegou enquanto voltava")
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      await page.getByText("Chegou enquanto voltava").waitFor()
      await page.evaluate(() => leaveApp(false))
      await enoughTime()
      assert.equal((await news()).length, 2)

      // A subscription that disappeared is made again when Lifeboard opens.
      await page.evaluate(() => localStorage.setItem("system-subscription", "null"))
      await page.goto(URL)
      await eventually(() => devices === 2)

      // Blocked in the system, and then erased from this device.
      await page.evaluate(() => localStorage.setItem("system-permission", '"denied"'))
      await page.goto(`${URL}/aparelho`)
      await section.getByText(/^As notificações estão bloqueadas neste aparelho/).waitFor()
      await section.evaluate((element) => element.scrollIntoView())
      await shoot(page, `${type.name()}-blocked`)
      await page.evaluate(() => localStorage.setItem("system-permission", '"granted"'))
      await page.evaluate(() => leaveApp(false))
      await section.getByText("Ligadas neste aparelho.").waitFor()
      page.once("dialog", (dialog) => dialog.accept())
      const removed = page.waitForRequest((request) => request.method() === "DELETE" && request.url().endsWith("/api/v1/push_subscription"))
      await page.getByRole("button", { name: "Apagar os dados deste aparelho" }).click()
      assert.match((await removed).postDataJSON().endpoint, new RegExp(`/send/${type.name()}-2$`))
      await page.getByText("Nenhum dado guardado, porque você apagou.").waitFor()
      assert.equal(await section.count(), 0)
      assert.equal(await page.evaluate(() => localStorage.getItem("system-subscription")), "null")
      assert.deepEqual(errors, [])

      // In a tab of an iPhone there is no way to have them, but the channels can be chosen.
      const tab = await (await browser.newContext(phone)).newPage()
      await tab.addInitScript(() => { delete window.PushManager })
      await tab.goto(`${URL}/aparelho`)
      const there = tab.locator("section", { has: tab.getByRole("heading", { name: "Notificações" }) })
      await there.getByText("adicione o Lifeboard à Tela de Início e abra por lá").waitFor()
      assert.deepEqual([ await there.getByRole("button").count(), await there.getByRole("switch").count() ], [ 0, 2 ])
      await there.evaluate((element) => element.scrollIntoView())
      await shoot(tab, `${type.name()}-not-installed`)
      await stop()
      await tab.reload()
      await there.getByText("é preciso ter conexão").waitFor({ timeout: 20000 })
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}

test("shows a push and opens it from the service worker in chromium", { timeout: 120000 }, async () => {
  await serve()
  await run("chat:channel[notas,Notas]")
  // The smaller one that Playwright uses by default never allows notifications.
  const browser = await chromium.launch({ channel: "chromium" })
  try {
    const context = await browser.newContext({ extraHTTPHeaders: OWNER, permissions: [ "notifications" ] })
    const page = await context.newPage()
    await page.goto(URL)
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker")
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    const { id } = await page.evaluate(async () => (await (await fetch("/api/v1/changes")).json()).collections.channels.saved[0])
    const shown = () => worker.evaluate(async () => (await registration.getNotifications()).map(({ title, body, tag, data }) => ({ title, body, tag, data })))

    const session = await context.newCDPSession(page)
    let registrationId
    session.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => { registrationId ??= registrations[0]?.registrationId })
    await session.send("ServiceWorker.enable")
    await eventually(() => registrationId)
    const push = (body) => session.send("ServiceWorker.deliverPushMessage", { origin: URL, registrationId, data: JSON.stringify({ title: "Notas", body, path: `/conversas/${id}`, tag: `channel-${id}` }) })
    await push("Primeira")
    await eventually(async () => (await shown()).length === 1)
    await push("Segunda")
    await eventually(async () => (await shown())[0]?.body === "Segunda")
    assert.deepEqual(await shown(), [ { title: "Notas", body: "Segunda", tag: `channel-${id}`, data: { path: `/conversas/${id}` } } ])

    // Only a real tap can bring a window to the front, so that part is made up.
    const tap = () => worker.evaluate(async () => {
      WindowClient.prototype.focus = async function () { return this }
      clients.openWindow = async (path) => { self.opened = path }
      const [ notification ] = await registration.getNotifications()
      dispatchEvent(new NotificationEvent("notificationclick", { notification }))
    })
    await tap()
    await page.getByRole("heading", { name: "Notas" }).waitFor()
    assert.equal(new globalThis.URL(page.url()).pathname, `/conversas/${id}`)
    await eventually(async () => (await shown()).length === 0)

    await push("Terceira")
    await eventually(async () => (await shown()).length === 1)
    await page.close()
    await tap()
    await eventually(async () => await worker.evaluate(() => self.opened) === `/conversas/${id}`)
  } finally {
    await browser.close()
    await stop()
    rmSync(join(dir, "data"), { recursive: true, force: true })
  }
})
