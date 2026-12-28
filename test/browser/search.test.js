// Searches the log and the tasks in real browsers, from every screen and with
// the server off. Uses the made-up vault.
import { before, test } from "node:test"
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, eventually, iso, serve, stop, URL, writeDaily } from "./support.js"

const DAY = "2019-03-04"
const pad = (number) => String(number).padStart(2, "0")

before(() => {
  writeDaily(iso, "## Log\n\n- 07:00 — Hoje reguei as plantas #log/casa\n")
  // Long enough to have to scroll to the entry, and to show the results in parts.
  writeDaily(DAY, `## Log\n\n${Array.from({ length: 60 }, (_, i) =>
    `- ${pad(Math.floor(i / 4))}:${pad(i % 4 * 15)} — ${i === 30 ? "Comi **pão de queijo** na casa da [[Fulana de Tal|vó]]" : `Li a página ${i}`} #log/casa\n`).join("")}`)
  writeFileSync(join(dir, "vault/References/Horta.md"), [
    "---", "type: area", "---", "", `- [ ] Comprar pão para a vó 📅 ${iso}`, "- [x] Assar pão ✅ 2019-03-05", "- [-] Vender pão", ""
  ].join("\n"))
})

// Runs in the page: what the magnifier covers, or why it can't be used.
const problems = () => {
  const link = document.querySelector(".to-search")
  if (!link) return "missing"
  const box = link.getBoundingClientRect()
  if (box.width < 44 || box.height < 44 || box.top < 0 || box.bottom > 80 || box.right > innerWidth) return `at ${JSON.stringify(box)}`
  const texts = [ ...document.querySelectorAll("h1, .back, .lead, .notice, .around > *") ].flatMap((element) => {
    if (element.matches(".around > *, .notice")) return [ element.getBoundingClientRect() ]
    const range = document.createRange()
    range.selectNodeContents(element)
    return [ ...range.getClientRects() ]
  })
  if (texts.some((text) => text.left < box.right && text.right > box.left && text.top < box.bottom && text.bottom > box.top)) return "over something"
  return document.documentElement.scrollWidth > innerWidth ? "too wide" : ""
}

for (const browserType of [ chromium, webkit ]) {
  test(`searches everything in ${browserType.name()}`, { timeout: 120000 }, async () => {
    await serve()
    const browser = await browserType.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      const page = await context.newPage()
      const errors = []
      // WebKit complains when a page is left while it is still using its caches.
      page.on("pageerror", ({ message }) => { if (message !== "Context is stopped") errors.push(message) })
      const field = page.getByRole("searchbox")
      const results = page.locator(".results li")
      const settled = () => page.waitForTimeout(400)

      await page.goto(URL)
      await page.getByText("Hoje reguei").waitFor()
      await eventually(() => page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state === "activated"))
      await eventually(() => page.evaluate(async () => (await (await caches.open("lifeboard-images")).keys()).length === 3))
      await page.goto(`${URL}/cafes`)
      const coffee = await page.locator(".rows a").first().getAttribute("href")
      await page.goto(`${URL}/treinos`)
      const workout = await page.locator(".rows a").first().getAttribute("href")

      // From here on there is no server.
      await stop()

      // Every screen has the way in, without covering anything.
      for (const path of [ "/", `/dias/${DAY}`, "/dias/2030-01-09", "/tarefas", "/cafes", coffee, "/treinos", workout, "/aparelho", "/nada" ]) {
        await page.goto(URL + path)
        await page.locator(".notice", { hasText: "Sem conexão" }).waitFor()
        assert.equal(await page.evaluate(problems), "", path)
        await page.getByRole("link", { name: "Buscar" }).click()
        await field.waitFor()
        assert.equal(new globalThis.URL(page.url()).pathname, "/busca")
        assert.equal(await page.locator(".to-search").count(), 0)
        await page.goBack()
        await page.getByRole("link", { name: "Buscar" }).waitFor()
        assert.equal(new globalThis.URL(page.url()).pathname, path)
      }

      // The field has the focus before the tap ends, or an iPhone wouldn't open
      // the keyboard.
      await settled()
      assert.equal(await page.evaluate(() => {
        document.querySelector(".to-search").click()
        return document.activeElement.type
      }), "search")
      await page.getByText("Procura em").waitFor()
      assert.equal(await results.count(), 0)

      // What is still to be done comes first, then the latest.
      await page.keyboard.type("PAO")
      const texts = (await results.allInnerTexts()).map((text) => text.replace(/\s+/g, " "))
      assert.match(texts[0], /^Tarefa aberta, para .+ · Horta Comprar pão para a vó$/)
      assert.deepEqual(texts.slice(1), [
        "qui, 10/01/2030, 09:30 · compras Fui na Padaria de Papel com o Fulano Padaria de Papel, Vila Inventada · 📍 Rua Um, 1 · Centro · Pão francês: R$ 5,00. Na padaria · O pão · original",
        "Tarefa concluída em ter, 05/03/2019 · Horta Assar pão",
        "seg, 04/03/2019, 07:30 · casa Comi pão de queijo na casa da vó",
        "Tarefa cancelada · Horta Vender pão"
      ])
      assert.deepEqual([ ...new Set(await page.locator(".results mark").allInnerTexts()) ], [ "pão", "Pão" ])
      assert.match(await results.first().getByRole("link").getAttribute("href"), /^obsidian:\/\/open\?vault=vault&file=Horta$/)

      // The words can come in any order, and the filter keeps only one type.
      await field.fill("vó  pão")
      assert.equal(await results.count(), 2)
      await page.getByRole("button", { name: "Log 1" }).click()
      assert.equal(await results.count(), 1)
      assert.equal(await page.getByRole("status").filter({ hasText: "resultado" }).innerText(), "1 resultado")
      await field.fill("vender pão")
      await page.getByText("Nada em Log").waitFor()
      await field.fill("nada disso existe")
      await page.getByText("Nada encontrado").waitFor()
      await page.getByRole("button", { name: "Limpar" }).click()
      await page.getByText("Procura em").waitFor()
      assert.ok(await field.evaluate((input) => input === document.activeElement))

      // Many results come in parts, and going back returns to the same place.
      await field.fill("casa")
      assert.equal(await results.count(), 30)
      await page.getByRole("button", { name: /^Mostrar mais/ }).click()
      assert.equal(await results.count(), 60)
      const result = page.locator(".results a", { hasText: "pão de queijo" })
      await result.scrollIntoViewIfNeeded()
      const place = await page.evaluate(() => scrollY)
      assert.ok(place > 0)
      await result.click()
      await page.getByRole("heading", { name: "Segunda-feira, 4 de março de 2019" }).waitFor()
      await settled()
      const entry = page.locator(".log li.revealed")
      assert.match(await entry.innerText(), /pão de queijo/)
      assert.ok(await page.evaluate(() => scrollY) > 0)
      const top = await entry.evaluate((element) => element.getBoundingClientRect().top)
      assert.ok(top >= 0 && top < 100, `at ${top}`)

      await page.goBack()
      await field.waitFor()
      assert.equal(await field.inputValue(), "casa")
      assert.equal(await page.getByRole("button", { pressed: true }).innerText(), "Log 61")
      assert.equal(await results.count(), 60)
      assert.equal(await page.evaluate(() => scrollY), place)
      assert.ok(await field.evaluate((input) => input !== document.activeElement))
      await settled()

      // Opening it again starts over.
      await page.goBack()
      await page.getByRole("link", { name: "Buscar" }).click()
      assert.equal(await field.inputValue(), "")

      // With reduced motion the mark goes away without fading.
      await page.emulateMedia({ reducedMotion: "reduce" })
      await field.fill("pao de queijo vo")
      await results.getByRole("link").click()
      assert.equal(await entry.locator("> div").evaluate((element) => getComputedStyle(element).animationTimingFunction), "steps(1)")

      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
    }
  })
}
