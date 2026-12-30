// Completes and reopens tasks in real browsers, and checks what is written to
// the notes of the made-up vault.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, errorsIn, eventually, iso, isoTomorrow, isoYesterday, OWNER, serve, stop, URL, writeDaily } from "./support.js"

const file = join(dir, "vault/References/Horta.md")
const read = () => readFileSync(file, "utf8")
const NOTE = [
  "---", "type: area", "updated-at: 2030-01-01 08:00", "---", "", "## Tarefas", "", `- [ ] Regar as [[Plantas|plantas]] #casa 🔼 📅 ${iso}`, "  Só de manhã.",
  `- [ ] Colher 🔁 every day when done 📅 ${isoYesterday}`, `- [ ] Adubar 🔁 every weekday 📅 ${iso}`, `- [ ] Semear 📅 ${isoTomorrow}`,
  `- [x] Plantar ✅ ${isoYesterday}`, "", "Fim  "
].join("\n")

for (const browserType of [ chromium, webkit ]) {
  test(`completes tasks in ${browserType.name()}`, { timeout: 180000 }, async () => {
    writeFileSync(file, NOTE)
    writeDaily(isoYesterday, "## Log\n\n- 07:00 — Ontem foi assim #log/casa\n")
    await serve()
    const browser = await browserType.launch()
    try {
      // Requests that go through a service worker can't be delayed below.
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: OWNER, serviceWorkers: "block" })
      const page = await context.newPage()
      const errors = errorsIn(page)
      const list = (name) => page.locator("section", { has: page.getByRole("heading", { name }) })
      const button = (name) => page.getByRole("button", { name })
      const leaves = (name, text) => list(name).getByText(text).waitFor({ state: "detached" })
      const soon = page.locator("details", { hasText: "Próximos 7 dias" })

      await page.goto(`${URL}/tarefas`)
      await button("Concluir Regar as plantas").waitFor()
      const { width, height, x } = await button("Concluir Regar as plantas").boundingBox()
      assert.ok(width >= 44 && height >= 44 && x >= 0)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

      // While it is being saved, the button shows it and a second tap does nothing.
      let requests = 0
      await context.route("**/completion", async (route) => {
        requests += 1
        await new Promise((resolve) => setTimeout(resolve, 500))
        await route.continue()
      })
      await button("Concluir Regar as plantas").dblclick()
      assert.equal(await button("Concluir Regar as plantas").getAttribute("aria-busy"), "true")
      await button("Reabrir Regar as plantas").waitFor()
      await page.locator(".next").waitFor({ state: "detached" })
      assert.equal(requests, 1)
      await context.unroute("**/completion")
      assert.equal(read(), NOTE.replace(`- [ ] Regar as [[Plantas|plantas]] #casa 🔼 📅 ${iso}`, `- [x] Regar as [[Plantas|plantas]] #casa 🔼 📅 ${iso} ✅ ${iso}`))
      assert.match(await page.getByRole("status").first().textContent(), /Concluída: Regar as plantas/)

      // The keyboard follows the task to the other list and back.
      await button("Reabrir Regar as plantas").focus()
      await page.keyboard.press("Enter")
      await button("Concluir Regar as plantas").waitFor()
      await eventually(() => page.evaluate(() => document.activeElement.getAttribute("aria-label")?.startsWith("Concluir Regar")))
      assert.equal(read(), NOTE)

      // A routine leaves its next occurrence above, which isn't for today.
      await button("Concluir Colher").click()
      await button("Reabrir Colher").waitFor()
      await leaves(/^Rotinas/, "Colher")
      const done = NOTE.replace(`- [ ] Colher 🔁 every day when done 📅 ${isoYesterday}`,
        `- [ ] Colher 🔁 every day when done 📅 ${isoTomorrow}\n- [x] Colher 🔁 every day when done 📅 ${isoYesterday} ✅ ${iso}`)
      assert.equal(read(), done)

      // It isn't undone when the next occurrence was changed in Obsidian.
      const changed = done.replace(`- [ ] Colher 🔁 every day when done 📅 ${isoTomorrow}`, `- [ ] Colher tudo 🔁 every day when done 📅 ${isoTomorrow}`)
      writeFileSync(file, changed)
      await button("Reabrir Colher").click()
      await list(/^Concluídas/).getByRole("alert").getByText("já mudou na nota").waitFor()
      assert.equal(read(), changed)
      writeFileSync(file, done)
      await button("Reabrir Colher").click()
      await button("Concluir Colher").waitFor()
      assert.equal(await page.getByRole("alert").count(), 0)
      assert.equal(read(), NOTE)

      // A rule it doesn't know isn't guessed, and what is due later can be done now.
      await button("Concluir Adubar").click()
      await list(/^Rotinas/).getByRole("alert").getByText("não sabe calcular a próxima data").waitFor()
      await soon.locator("summary").click()
      await button("Concluir Semear").click()
      await button("Reabrir Semear").click()
      await soon.getByRole("button", { name: "Concluir Semear" }).waitFor()
      assert.equal(read(), NOTE)

      // A task that was changed in Obsidian isn't touched, even if it left the screen.
      const renamed = NOTE.replace("Regar as [[Plantas|plantas]]", "Regar só as mudas")
      writeFileSync(file, renamed)
      await button("Concluir Regar as plantas").click()
      await page.getByRole("alert").getByText("Regar as plantas: Esta tarefa mudou no Obsidian").waitFor()
      await button("Concluir Regar só as mudas").waitFor()
      assert.equal(read(), renamed)

      // Past days are only for reading.
      await page.goto(`${URL}/dias/${isoYesterday}`)
      await page.getByText("Plantar").waitFor()
      assert.equal(await page.locator(".tasks").getByRole("button").count(), 0)

      // Offline, it says why once, and the buttons are off.
      await page.goto(`${URL}/tarefas`)
      await button("Concluir Colher").waitFor()
      await stop()
      await button("Concluir Colher").click()
      await page.getByText("é preciso estar com conexão").waitFor()
      assert.equal(await page.getByText("é preciso estar com conexão").count(), 1)
      assert.ok(await button("Concluir Colher").isDisabled())
      assert.ok(await button("Concluir Regar só as mudas").isDisabled())
      assert.equal(read(), renamed)
      assert.deepEqual(errors, [])

      // Another person can see the tasks, but not complete them.
      await serve()
      const other = await (await browser.newContext({ extraHTTPHeaders: { "Tailscale-User-Login": "outra@example.com" } })).newPage()
      await other.goto(`${URL}/tarefas`)
      await other.getByRole("button", { name: "Concluir Colher" }).click()
      await other.getByRole("alert").getByText("não tem permissão").waitFor()
      assert.equal(read(), renamed)
    } finally {
      await browser.close()
      await stop()
    }
  })
}
