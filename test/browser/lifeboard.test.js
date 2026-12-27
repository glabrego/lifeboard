// Opens Lifeboard in real browsers, with the server on, hanging, off and
// updated. Uses the made-up vault.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { networkInterfaces, tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, webkit } from "playwright"

const PORT = 3499
const URL = `http://localhost:${PORT}`
const dir = mkdtempSync(join(tmpdir(), "lifeboard-"))
const diary = join(dir, "vault/Notes/2030-01-02_08-00_diario-extracao-cafe-imaginario.md")
const env = {
  ...process.env, PORT, LIFEBOARD_CONFIG_DIR: dir, LIFEBOARD_DATA_DIR: join(dir, "data"),
  LIFEBOARD_VAULT_PATH: join(dir, "vault"), LIFEBOARD_HOSTS: "localhost"
}
let server

before(() => {
  writeFileSync(join(dir, "root_key"), "ab".repeat(32), { mode: 0o600 })
  cpSync("test/fixtures/vault", join(dir, "vault"), { recursive: true })
})
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }) })

async function serve() {
  server = spawn("bin/serve", { env, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
  await eventually(async () => (await (await fetch(`${URL}/api/v1/changes`)).json()).source.read_at, 60000)
}

async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return
  const exited = new Promise((resolve) => server.once("exit", resolve))
  server.kill("SIGTERM")
  await exited
}

async function eventually(check, timeout = 15000) {
  const limit = Date.now() + timeout
  for (;;) {
    if (await Promise.resolve().then(check).catch(() => false)) return
    if (Date.now() > limit) throw new Error(`Timed out: ${check}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

test("answers only on the local interface", { timeout: 90000 }, async () => {
  await serve()
  const others = Object.values(networkInterfaces()).flat().filter((net) => net.family === "IPv4" && !net.internal)
  for (const { address } of others) {
    await assert.rejects(fetch(`http://${address}:${PORT}/up`, { signal: AbortSignal.timeout(3000) }), address)
  }
  await stop()
})

// Runs in the page.
const countBrews = () => new Promise((resolve) => {
  indexedDB.open("lifeboard").onsuccess = ({ target: { result } }) => {
    const all = result.transaction("brews").objectStore("brews").count()
    all.onsuccess = () => { result.close(); resolve(all.result) }
  }
})

for (const browserType of [ chromium, webkit ]) {
  test(`works like an app in ${browserType.name()}`, { timeout: 180000 }, async () => {
    const original = readFileSync(diary, "utf8")
    await serve()
    const browser = await browserType.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const page = await context.newPage()
      const errors = []
      page.on("pageerror", (error) => errors.push(error.message))
      const heading = page.locator("h1")
      const notice = page.locator(".notice", { hasText: "Sem conexão" })

      await page.goto(URL)
      await page.getByText("A última foi").waitFor()
      await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === "activated")
      assert.equal(await notice.count(), 0)

      // Screens change without loading a page, and going back keeps the place.
      await page.evaluate(() => { window.samePage = true })
      await page.getByRole("link", { name: "Cafés" }).click()
      await page.getByRole("heading", { name: "Cafés" }).waitFor()
      await page.waitForTimeout(400)
      await page.evaluate(() => scrollTo(0, 200))
      const place = await page.evaluate(() => scrollY)
      await page.locator(".rows a", { hasText: "Café Imaginário" }).evaluate((link) => link.click())
      await page.getByRole("heading", { name: "Café Imaginário" }).waitFor()
      assert.equal(await page.evaluate(() => scrollY), 0)
      const coffee = new globalThis.URL(page.url()).pathname
      await page.goBack()
      await page.getByRole("heading", { name: "Cafés" }).waitFor()
      assert.equal(await page.evaluate(() => scrollY), place)
      assert.ok(await page.evaluate(() => window.samePage))

      // A change in the vault shows up by itself, on the open screen.
      await page.evaluate((path) => document.querySelector(`.rows a[href="${path}"]`).click(), coffee)
      await page.getByText("Um pouco amargo").waitFor()
      writeFileSync(diary, original.replace("Um pouco amargo", "Mudou no vault"))
      await stop()
      await serve()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      await page.getByText("Mudou no vault").waitFor()

      // With a server that never answers, it opens just as fast.
      await context.route("**/api/**", () => {})
      const started = Date.now()
      await page.goto(URL)
      await page.getByText("A última foi").waitFor()
      const took = Date.now() - started
      assert.ok(took < 1500, `took ${took} ms`)
      await context.unroute("**/api/**")

      // Without the server, every address opens, even in a new tab.
      await stop()
      const other = await context.newPage()
      for (const [ path, title ] of [ [ "/cafes", "Cafés" ], [ coffee, "Café Imaginário" ], [ "/aparelho", "Este aparelho" ] ]) {
        await other.goto(URL + path)
        await other.getByRole("heading", { name: title, exact: true }).waitFor()
        await other.locator(".notice", { hasText: "Sem conexão" }).waitFor()
        assert.ok(await other.evaluate(() => document.fonts.load("40px Newsreader").then((fonts) => fonts.length)), path)
      }
      await other.goto(`${URL}/cafes`)
      await other.getByRole("button", { name: "Espresso" }).click()
      assert.equal(await other.locator(".brews li").count(), 1)
      await other.close()

      // It goes back to normal on its own once the server returns.
      await page.goto(URL)
      await notice.waitFor()
      await serve()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      await notice.waitFor({ state: "detached" })

      // Deleting the data really removes it, and it only returns when asked.
      await page.getByRole("link", { name: "Aparelho" }).click()
      page.once("dialog", (dialog) => dialog.accept())
      await page.getByRole("button", { name: "Apagar os dados" }).click()
      await page.getByText("porque você apagou").waitFor()
      await page.goto(URL)
      await page.waitForTimeout(500)
      assert.match(await page.locator("main").innerText(), /Você apagou os dados/)
      assert.equal(await page.evaluate(countBrews), 0)
      await page.getByRole("button", { name: "Baixar de novo" }).click()
      await page.getByText("A última foi").waitFor()
      assert.equal(await page.evaluate(countBrews), 5)

      // A removal interrupted halfway is finished the next time it opens.
      await page.evaluate(() => localStorage.setItem("lifeboard-left", ""))
      await page.goto(URL)
      await page.getByText("Você apagou os dados").waitFor()
      assert.equal(await page.evaluate(countBrews), 0)

      assert.ok(await heading.innerText())
      assert.deepEqual(errors, [])
    } finally {
      writeFileSync(diary, original)
      await browser.close()
      await stop()
    }
  })
}
