// Answers between two "||", which nobody can see before he taps them.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, iso, OWNER, serve, stop, URL, writeDaily } from "./support.js"

const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})

async function call(method, path, body) {
  const headers = { Authorization: `Bearer ${readFileSync(join(dir, "access"), "utf8")}`, "Content-Type": "application/json" }
  const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.status === 201 ? (await response.json()).id : undefined
}
const write = (text, more = {}) => call("POST", "messages", { channel: "notas", text, ...more })

const shots = process.env.SHOTS
async function shoot(page, name) {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  for (const colorScheme of [ "light", "dark" ]) {
    await page.emulateMedia({ colorScheme })
    await page.screenshot({ path: join(shots, `${name}-${colorScheme}.png`) })
  }
}

const SHORT = "**Quiz do dia.** Quem era o prisioneiro de Azkaban?\n\nResposta: ||**Sirius** Black 🐕||"
const LONG = "E por que ele fugiu? ||Porque viu a foto do rato no jornal, entendeu que [Pedro](https://example.com/pedro) estava vivo, dentro da escola, e quis proteger o afilhado antes que fosse tarde|| Conta depois se acertou."

for (const type of [ chromium, webkit ]) {
  test(`covers the answers in ${type.name()}`, { timeout: 180000 }, async () => {
    writeDaily(iso, "## Log\n\n- 08:00 — Li um capítulo, e o traidor é ||Rabicho|| #log/leitura\n  > [!photo]- Foto de ||Pedro||\n  > No jornal\n")
    await serve()
    await run("chat:channel[notas,Notas]")
    await run(`chat:access[${join(dir, "access")}]`)
    const browser = await type.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", hasTouch: true, isMobile: true, reducedMotion: "reduce" })
      const page = await context.newPage()
      const errors = errorsIn(page)
      const opened = []
      context.on("page", (other) => opened.push(other))
      const covered = page.getByRole("button", { name: "Mostrar resposta escondida" })
      const copied = () => page.evaluate(() => {
        getSelection().selectAllChildren(document.querySelector("main"))
        const text = getSelection().toString()
        getSelection().removeAllRanges()
        return text
      })
      const read = () => page.locator("main").ariaSnapshot()

      await write(SHORT)
      await write(LONG)
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas.*E por que ele fugiu\? ▒▒▒ Conta depois/ }).click()
      await covered.nth(1).waitFor()
      assert.equal(await covered.count(), 2)
      for (const words of [ await copied(), await read() ]) {
        assert.match(words, /Quem era o prisioneiro/)
        assert.doesNotMatch(words, /Sirius|Pedro|jornal/)
      }
      await shoot(page, `${type.name()}-covered`)

      // The tap falls on the link, which stays closed, and nothing moves.
      const places = () => page.locator(".bubble, .bubble .spoiler, .bubble small").evaluateAll((all) => all.map((element) => JSON.stringify(element.getBoundingClientRect())))
      const before = await places()
      const link = await page.locator(".bubble .spoiler a").boundingBox()
      assert.ok((await covered.last().boundingBox()).height > 60, "Breaks over several lines")
      await page.touchscreen.tap(link.x + link.width / 2, link.y + link.height / 2)
      await page.getByRole("link", { name: "Pedro" }).waitFor()
      assert.equal(await covered.count(), 1)
      assert.deepEqual(await places(), before)
      assert.match(await copied(), /jornal/)
      assert.doesNotMatch(await copied(), /Sirius/)
      await page.waitForTimeout(300)
      assert.equal(opened.length, 0)

      // With a keyboard, which stays in the same place.
      await covered.focus()
      await page.keyboard.press("a")
      assert.equal(await covered.count(), 1)
      await page.keyboard.press("Enter")
      await covered.waitFor({ state: "detached" })
      assert.match(await page.evaluate(() => document.activeElement.textContent), /^Sirius Black/)
      assert.match(await read(), /Sirius/)
      assert.deepEqual(await places(), before)
      await shoot(page, `${type.name()}-uncovered`)

      // Uncovered, the link works as any other.
      await context.route("https://example.com/**", (route) => route.fulfill({ body: "Pedro" }))
      await page.getByRole("link", { name: "Pedro" }).tap()
      await eventually(() => opened.length === 1)
      await opened[0].close()

      // Never seen while it is written, not even for a moment.
      await page.evaluate(() => {
        window.seen = []
        const look = () => {
          for (const element of document.querySelectorAll(".bubble:last-child .text")) window.seen.push(element.innerText)
        }
        new MutationObserver(look).observe(document.querySelector(".talk"), { childList: true, subtree: true, characterData: true })
      })
      const id = await write("Qual é o feitiço? ||Expecto", { writing: true })
      await covered.waitFor()
      await call("PATCH", `messages/${id}`, { text: "Qual é o feitiço? ||Expecto Patronum|", writing: true })
      await page.getByText("Patronum").waitFor({ state: "attached" })
      await call("PATCH", `messages/${id}`, { text: "Qual é o feitiço? ||Expecto Patronum|| Boa sorte!", writing: false })
      await page.getByText("Boa sorte!").waitFor()
      assert.equal(await covered.count(), 1)
      const seen = await page.evaluate(() => window.seen)
      assert.ok(seen.length > 0)
      for (const text of seen) assert.doesNotMatch(text, /Expecto|Patronum/)

      // One that never ends is only a text.
      const open = await write("Em Ruby, a || b", { writing: true })
      await covered.nth(1).waitFor()
      await call("PATCH", `messages/${open}`, { text: "Em Ruby, a || b", writing: false })
      await page.getByText("Em Ruby, a || b", { exact: true }).waitFor()
      assert.equal(await covered.count(), 1)

      // The space bar too, inside a link that isn't followed.
      await write("[Veja ||aqui||](/tarefas)")
      await covered.nth(1).focus()
      await page.keyboard.press("Space")
      await eventually(async () => await covered.count() === 1)
      assert.match(page.url(), /\/conversas\/\d+$/)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

      // The search finds the message, and not by what is covered.
      await page.goto(`${URL}/busca`)
      const field = page.getByRole("searchbox")
      await field.fill("prisioneiro")
      await page.locator(".results a", { hasText: "Resposta: ▒▒▒" }).waitFor()
      await field.fill("sirius")
      await page.getByText("Nada encontrado com “sirius”").waitFor()

      // The log of the vault does the same.
      await page.goto(URL)
      await covered.first().waitFor()
      assert.doesNotMatch(await read(), /Rabicho|Pedro/)
      await shoot(page, `${type.name()}-log`)
      await covered.first().tap()
      await page.getByText("Rabicho").waitFor()
      assert.match(await read(), /Rabicho/)

      // In the title of a card that opens with a tap, the first one only uncovers.
      for (const open of [ false, true ]) {
        await page.locator("summary .spoiler").tap()
        assert.equal(await covered.count(), 0)
        assert.equal(await page.locator("details.card").evaluate((card) => card.open), open)
      }
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
