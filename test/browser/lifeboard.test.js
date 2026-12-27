// Opens Lifeboard in real browsers, with the server on, hanging, off and
// updated. Uses the made-up vault.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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
// The home screen shows the log of the day in which the test runs.
const now = new Date()
const iso = [ now.getFullYear(), now.getMonth() + 1, now.getDate() ].map((part) => String(part).padStart(2, "0")).join("-")
const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
const isoYesterday = [ yesterday.getFullYear(), yesterday.getMonth() + 1, yesterday.getDate() ].map((part) => String(part).padStart(2, "0")).join("-")
const daily = (day) => join(dir, `vault/Journal/${day.slice(0, 4)}/${day.slice(5, 7)}/${day}.md`)
let server

before(() => {
  writeFileSync(join(dir, "root_key"), "ab".repeat(32), { mode: 0o600 })
  cpSync("test/fixtures/vault", join(dir, "vault"), { recursive: true })
  const log = readFileSync("test/fixtures/vault/Journal/2030/01/2030-01-10.md", "utf8")
  for (const day of [ iso, isoYesterday ]) mkdirSync(join(daily(day), ".."), { recursive: true })
  writeFileSync(daily(iso), log)
  writeFileSync(join(dir, "vault/References/Horta.md"), [
    "---", "type: area", "---", "", `- [ ] Regar as [[Plantas|plantas]] #casa 🔼 📅 ${iso}`, "  Só de manhã.",
    `- [ ] Colher 🔁 every day when done 📅 ${isoYesterday}`, `- [x] Podar ✅ ${iso}`, `- [x] Plantar ✅ ${isoYesterday}`, ""
  ].join("\n"))
  writeFileSync(daily(isoYesterday), "## Log\n\n- 07:00 — Ontem foi assim #log/casa\n")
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
      await page.getByText("ficou doce").waitFor()
      await eventually(() => page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state === "activated"))
      assert.equal(await notice.count(), 0)

      // The log of today comes first, in the order of the note, then the charts.
      assert.deepEqual(await page.locator(".log time").allInnerTexts(), [ "08:12", "09:30", "08:50", "18:00" ])
      assert.ok(await page.evaluate(() => document.querySelector(".log").getBoundingClientRect().bottom <= document.querySelector(".days").getBoundingClientRect().top))
      const movement = page.locator("section", { has: page.getByRole("heading", { name: "Movimento" }) })
      assert.match(await movement.innerText(), /5\s+km em\s+50 min/)
      assert.equal(await movement.locator("text.value").innerHTML(), "5")
      await movement.getByRole("button", { name: "Tempo" }).click()
      assert.equal(await movement.locator("text.value").innerHTML(), "0,8")
      assert.equal(await page.locator(".log .card").count(), 3)
      assert.equal(await page.locator("details.card[open]").count(), 0)
      assert.match(await page.getByRole("link", { name: "Fulano" }).getAttribute("href"), /^obsidian:\/\/open\?vault=vault&file=Fulano%20de%20Tal$/)
      assert.match(await page.getByRole("link", { name: "Café Imaginário" }).getAttribute("href"), /^\/cafes\/\d+$/)
      await eventually(() => page.evaluate(async () => (await (await caches.open("lifeboard-images")).keys()).length === 3))

      // Other days are one step away, and going back returns to today.
      await page.getByRole("link", { name: /^Dia anterior/ }).click()
      await page.getByText("Ontem foi assim").waitFor()
      assert.equal(new globalThis.URL(page.url()).pathname, `/dias/${isoYesterday}`)
      assert.match(await page.locator("section", { has: page.getByRole("heading", { name: "Concluídas" }) }).innerText(), /Plantar/)
      assert.equal(await page.locator(".open-tasks").count(), 0)
      await page.waitForTimeout(400)
      await page.goBack()
      await page.getByText("ficou doce").waitFor()
      await page.waitForTimeout(400)

      // Open tasks take one line above the log, and lead to the whole list.
      const open = page.locator(".open-tasks")
      const count = Number.parseInt(await open.innerText())
      assert.ok(await page.evaluate(() => document.querySelector(".open-tasks").getBoundingClientRect().bottom <= document.querySelector(".log").getBoundingClientRect().top))
      await open.click()
      await page.getByRole("heading", { name: "Tarefas", exact: true }).waitFor()
      const tasks = page.locator(".tasks:not(.done)")
      assert.equal(await tasks.locator("li").count(), count)
      assert.match(await tasks.first().innerText(), /Regar as plantas\s+Horta · prioridade média/)
      await page.getByText("Detalhes").first().click()
      await page.getByText("Só de manhã.").waitFor()
      assert.match(await page.locator(".tasks.done").innerText(), /Podar/)
      await page.waitForTimeout(400)
      await page.goBack()
      await page.getByText("ficou doce").waitFor()
      await page.waitForTimeout(400)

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

      // Workouts have a list too, and each one leads to its day.
      await page.getByRole("link", { name: "Treinos" }).click()
      await page.getByRole("heading", { name: "Treinos" }).waitFor()
      await page.waitForTimeout(400)
      assert.equal(await page.locator(".rows a").count(), 2)
      await page.locator(".rows a").last().click()
      await page.getByRole("heading", { name: "Caminhada de quinta" }).waitFor()
      const workout = new globalThis.URL(page.url()).pathname
      assert.match(await page.locator("dl").innerText(), /5 km\s+Tempo\s+50 min/)
      assert.equal(await page.locator("nav a[aria-current]").innerText(), "Treinos")
      await page.waitForTimeout(400)
      await page.getByRole("link", { name: "Ver o dia inteiro" }).click()
      await page.getByText("ficou doce").waitFor()
      await page.waitForTimeout(400)
      await page.getByRole("link", { name: "Cafés" }).click()
      await page.locator(`.rows a[href="${coffee}"]`).waitFor()
      await page.waitForTimeout(400)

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
      await page.getByText("ficou doce").waitFor()
      const took = Date.now() - started
      assert.ok(took < 1500, `took ${took} ms`)
      await context.unroute("**/api/**")

      // Without the server, every address opens, even in a new tab.
      await stop()
      const other = await context.newPage()
      await other.emulateMedia({ colorScheme: "dark" })
      await other.goto(URL)
      const map = other.getByAltText("Mapa: Padaria de Papel, Vila Inventada")
      await map.scrollIntoViewIfNeeded()
      await eventually(() => map.evaluate((image) => image.complete && image.naturalWidth === 960))
      const [ light, dark ] = await map.evaluate((image) => [ image.src, image.currentSrc ])
      assert.notEqual(light, dark)
      for (const [ path, title ] of [ [ "/cafes", "Cafés" ], [ coffee, "Café Imaginário" ], [ "/tarefas", "Tarefas" ], [ "/treinos", "Treinos" ], [ workout, "Caminhada de quinta" ], [ "/aparelho", "Este aparelho" ] ]) {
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
      assert.ok(!(await page.evaluate(() => caches.keys())).includes("lifeboard-images"))
      await page.getByRole("button", { name: "Baixar de novo" }).click()
      await page.getByText("ficou doce").waitFor()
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
