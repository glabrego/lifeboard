// Opens Lifeboard in real browsers, stops the server, and checks that
// everything can still be read. Uses the made-up vault.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { networkInterfaces, tmpdir } from "node:os"
import { join } from "node:path"
import { chromium, webkit } from "playwright"

const PORT = 3499
const URL = `http://localhost:${PORT}`
const dir = mkdtempSync(join(tmpdir(), "lifeboard-"))
let server

const env = {
  ...process.env, PORT, RAILS_ENV: "production", LIFEBOARD_CONFIG_DIR: dir, LIFEBOARD_DATA_DIR: join(dir, "data"),
  LIFEBOARD_VAULT_PATH: "test/fixtures/vault", LIFEBOARD_HOSTS: "localhost"
}

before(() => {
  writeFileSync(join(dir, "root_key"), "ab".repeat(32), { mode: 0o600 })
  execFileSync("bin/rails", [ "assets:precompile" ], { env, stdio: "ignore" })
})
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }) })

async function serve() {
  server = spawn("bin/serve", { env, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
  await eventually(async () => {
    const copy = await (await fetch(`${URL}/offline`)).json()
    return copy.data_as_of && Object.keys(copy.pages).length === 5
  }, 90000)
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
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

test("answers only on the local interface", { timeout: 120000 }, async () => {
  await serve()
  const others = Object.values(networkInterfaces()).flat().filter((net) => net.family === "IPv4" && !net.internal)
  for (const { address } of others) {
    await assert.rejects(fetch(`http://${address}:${PORT}/up`, { signal: AbortSignal.timeout(3000) }), address)
  }
  await stop()
})

const copyState = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("lifeboard-copy")))

for (const browserType of [ chromium, webkit ]) {
  test(`reads everything offline in ${browserType.name()}`, { timeout: 180000 }, async () => {
    await serve()
    const browser = await browserType.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const page = await context.newPage()
      const errors = []
      page.on("pageerror", (error) => errors.push(error.message))

      await page.goto(URL)
      await eventually(async () => (await copyState(page))?.complete)
      assert.equal(await page.locator("[data-offline-notice]").isVisible(), false)
      const paths = Object.keys((await copyState(page)).pages)

      await stop()

      // None of these were opened before, except the home page.
      for (const path of paths) {
        await page.goto(URL + path)
        assert.equal(await page.locator("[data-offline-notice]").isVisible(), true, path)
        assert.ok(await page.locator("h1").innerText(), path)
        const font = await page.evaluate(() => document.fonts.ready.then(() => document.fonts.check("40px Newsreader")))
        assert.ok(font, `${path} without its font`)
      }

      await page.goto(`${URL}/cafes`)
      await page.getByRole("button", { name: "Espresso" }).click()
      assert.equal(await page.locator(".brews li:visible").count(), 1)
      assert.equal(await page.locator("[data-count]").innerText(), "1")

      await page.goto(`${URL}/cafes/999`)
      assert.match(await page.locator("body").innerText(), /não está guardada neste aparelho/)

      // It goes back to normal on its own once the server returns.
      await page.goto(URL)
      await serve()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      await eventually(async () => !(await page.locator("[data-offline-notice]").isVisible()))

      // Deleting the copy really removes it, and it doesn't come back alone.
      await page.goto(`${URL}/aparelho`)
      page.on("dialog", (dialog) => dialog.accept())
      await page.getByRole("button", { name: "Apagar a cópia" }).click()
      await page.getByText("porque você apagou").waitFor()
      await page.goto(URL)
      await page.waitForTimeout(1000)
      assert.deepEqual(await page.evaluate(() => caches.keys()), [])
      await stop()
      await assert.rejects(page.goto(URL))

      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
    }
  })
}
