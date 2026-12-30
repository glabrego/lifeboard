// The tab that says what to do next, and the page of each project, in real browsers.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, errorsIn, eventually, iso, isoTomorrow, isoYesterday, OWNER, serve, stop, URL } from "./support.js"

const garden = join(dir, "vault/References/Horta.md")
const pond = join(dir, "vault/References/Lago.md")
const shots = process.env.SHOTS
const far = "2099-05-10"
const GARDEN = [
  "---", "type: area", "---", "", "## Tarefas", "", `- [ ] Podar a [[Roseira]] ⏫ 📅 ${isoYesterday}`, "  Só os galhos secos.", `- [ ] Regar 📅 ${iso}`,
  `- [ ] Colher 🔽 📅 ${iso}`, `- [ ] Adubar 🔁 every day when done 📅 ${iso}`, "- [ ] Comprar um regador", `- [ ] Plantar um ipê 📅 ${far}`, "- [x] Cercar ✅ 2030-01-05", "", "## Notas", ""
].join("\n")
const POND = [ "---", "type: project", 'area: "[[Horta]]"', "---", "", "## Tarefas", "", `- [ ] Medir o fundo 🔼 📅 ${isoYesterday}`, "" ].join("\n")

for (const type of [ chromium, webkit ]) {
  test(`says what to do next in ${type.name()}`, { timeout: 180000 }, async () => {
    writeFileSync(garden, GARDEN)
    writeFileSync(pond, POND)
    await serve()
    const browser = await type.launch()
    const open = async (width, height, colorScheme = "light") => {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme, extraHTTPHeaders: OWNER, deviceScaleFactor: shots ? 2 : 1 })
      const page = await context.newPage()
      return { page, errors: errorsIn(page), context }
    }
    const shoot = async (page, name) => { if (shots) { await page.waitForTimeout(400); await page.screenshot({ path: join(shots, `${type.name()}-${name}.png`) }) } }
    try {
      const { page, errors, context } = await open(390, 844)
      const next = page.locator(".next")
      const list = (name) => page.locator("section", { has: page.getByRole("heading", { name }) })
      const button = (name, options) => page.getByRole("button", { name, ...options })
      const names = (within) => within.locator(".todo .name").allInnerTexts()
      const dialog = page.getByRole("dialog")
      // The other notes of the vault are of 2030, so their tasks may be here too.
      const ours = async (within) => (await names(within)).filter((name) => /Podar|Regar|Colher|Medir|Comprar|ipê/.test(name))
      // What leaves a list takes a moment to go.
      const has = async (within, expected) => {
        await eventually(async () => JSON.stringify(await ours(within)) === JSON.stringify(expected), 5000).catch(() => {})
        assert.deepEqual(await ours(within), expected)
      }
      const skipTo = async (name) => {
        for (let i = 0; i < 12 && !(await next.innerText()).includes(name); i += 1) await button("Ver outra").click()
        assert.match(await next.innerText(), new RegExp(name))
      }

      await page.goto(`${URL}/tarefas`)
      await skipTo("Podar a Roseira")
      assert.match(await next.innerText(), /Horta · de ontem/)
      // The one that is next isn't in the lists, and what is late has its own.
      await has(list(/^Atrasadas/), [ "Medir o fundo" ])
      await has(list(/^Hoje/), [ "Regar", "Colher" ])
      assert.equal(await page.getByText("Comprar um regador").count(), 0)
      // The color of the circle is the priority, which is also said.
      const color = (name) => button(name).locator(".ring").evaluate((ring) => getComputedStyle(ring).borderColor)
      const colors = await Promise.all([ "Concluir Podar a Roseira, prioridade alta", "Concluir Medir o fundo, prioridade média", "Concluir Colher, prioridade baixa", "Concluir Regar" ].map((name) => color(name)))
      assert.equal(new Set(colors).size, 4)
      await shoot(page, "tarefas")

      await next.getByRole("button", { name: "Podar a Roseira", exact: true }).click()
      await next.getByText("Só os galhos secos.").waitFor()
      await next.getByRole("link", { name: "Roseira" }).waitFor()
      await shoot(page, "em-seguida")

      // Another one takes its place, and it goes back to the list.
      await skipTo("Medir o fundo")
      await has(list(/^Atrasadas/), [ "Podar a Roseira" ])
      await skipTo("Podar a Roseira")

      // Together, and still so when it is opened again.
      await page.getByRole("switch", { name: "Atrasadas separadas" }).click()
      await list(/^Hoje e atrasadas/).waitFor()
      await list(/^Atrasadas/).waitFor({ state: "detached" })
      await page.reload()
      await skipTo("Podar a Roseira")
      await has(list(/^Hoje e atrasadas/), [ "Regar", "Colher", "Medir o fundo" ])
      assert.match(await list(/^Hoje e atrasadas/).innerText(), /Medir o fundo\s+ontem/)
      await page.getByRole("switch", { name: "Atrasadas separadas" }).click()

      // An area can be folded in one list, and stays so.
      const fold = list(/^Hoje/).getByRole("button", { name: /^Horta/ })
      await fold.click()
      await list(/^Hoje/).getByText("Regar").waitFor({ state: "detached" })
      await page.reload()
      assert.equal(await fold.getAttribute("aria-expanded"), "false")
      await has(list(/^Atrasadas/), [ "Medir o fundo" ])
      await fold.click()

      // What it is about, and another day for it.
      await list(/^Hoje/).getByRole("button", { name: "Regar", exact: true }).click()
      await list(/^Hoje/).getByRole("link", { name: "Editar no Obsidian" }).waitFor()
      await list(/^Hoje/).getByRole("button", { name: "Adiar" }).click()
      assert.equal(await dialog.getByRole("button", { name: /^Hoje/ }).count(), 0)
      const box = await dialog.boundingBox()
      assert.ok(Math.abs(box.y + box.height - 844) < 1 && box.width === 390, JSON.stringify(box))
      await shoot(page, "adiar")
      await dialog.getByRole("button", { name: /^Amanhã/ }).click()
      await list(/^Hoje/).locator(".name", { hasText: "Regar" }).waitFor({ state: "detached" })
      await dialog.waitFor({ state: "detached" })
      assert.equal(readFileSync(garden, "utf8"), GARDEN.replace(`Regar 📅 ${iso}`, `Regar 📅 ${isoTomorrow}`))
      assert.match(await page.getByRole("status").first().textContent(), /: Regar$/)

      // A day of his choice, after a tap outside that changes nothing.
      await skipTo("Podar a Roseira")
      await next.getByRole("button", { name: "Adiar" }).click()
      await page.mouse.click(200, 40)
      await dialog.waitFor({ state: "detached" })
      await next.getByRole("button", { name: "Adiar" }).click()
      await dialog.getByLabel("Outra data").fill(far)
      await dialog.getByRole("button", { name: /^Adiar para .*10\/05\/2099/ }).click()
      await eventually(async () => !(await next.innerText()).includes("Podar"))
      assert.ok(readFileSync(garden, "utf8").includes(`- [ ] Podar a [[Roseira]] ⏫ 📅 ${far}\n  Só os galhos secos.\n`))

      // One that changed in Obsidian isn't touched, and it says so.
      await list(/^Hoje/).getByRole("button", { name: "Colher", exact: true }).click()
      await list(/^Hoje/).getByRole("button", { name: "Adiar" }).click()
      const changed = readFileSync(garden, "utf8").replace("Colher 🔽", "Colher ⏫")
      writeFileSync(garden, changed)
      await dialog.getByRole("button", { name: /^Amanhã/ }).click()
      // The new priority takes it to another place, and the reason has to go with it.
      await dialog.waitFor({ state: "detached" })
      await page.waitForTimeout(1500)
      assert.equal(await page.getByRole("alert").getByText("mudou no Obsidian").count(), 1)
      assert.equal(readFileSync(garden, "utf8"), changed)

      // The project has everything, also without a date or too far.
      await page.locator(".area h3").getByRole("link", { name: "Horta" }).first().click()
      await page.getByRole("heading", { name: "Horta", level: 1 }).waitFor()
      assert.deepEqual(await names(list(/^Sem data/)), [ "Comprar um regador" ])
      assert.deepEqual((await names(list(/^Depois/))).sort(), [ "Plantar um ipê", "Podar a Roseira", "Regar" ])
      await button("Concluir Adubar").waitFor()
      await page.locator("summary", { hasText: "Concluídas" }).click()
      await page.getByText("Cercar").waitFor()
      await shoot(page, "projeto")

      // A new task goes to the note, below the others.
      const before = readFileSync(garden, "utf8")
      await button("Nova tarefa").click()
      assert.ok(await dialog.getByLabel("O que fazer").evaluate((field) => document.activeElement === field))
      assert.equal(await dialog.getByLabel("Projeto").evaluate((field) => field.selectedOptions[0].text.trim()), "Horta")
      assert.ok(await dialog.getByRole("button", { name: "Criar tarefa" }).isDisabled())
      await dialog.getByLabel("O que fazer").fill("Podar 📅 2030-01-01")
      await dialog.getByRole("button", { name: "Criar tarefa" }).click()
      await dialog.getByRole("alert").getByText("marcações que o Lifeboard não conhece").waitFor()
      assert.equal(readFileSync(garden, "utf8"), before)
      await dialog.getByLabel("O que fazer").fill("Colher as laranjas")
      await dialog.getByRole("button", { name: "Amanhã" }).click()
      await dialog.getByRole("button", { name: "Alta" }).click()
      await shoot(page, "nova")
      await dialog.getByRole("button", { name: /^Criar para/ }).click()
      await list(/^Depois/).getByRole("button", { name: "Concluir Colher as laranjas, prioridade alta" }).waitFor()
      assert.equal(readFileSync(garden, "utf8"), before.replace("- [x] Cercar ✅ 2030-01-05\n", `- [x] Cercar ✅ 2030-01-05\n- [ ] Colher as laranjas ⏫ 📅 ${isoTomorrow}\n`))

      // To a project inside it, and back to where he was.
      await page.getByRole("link", { name: /^Lago/ }).click()
      await page.getByRole("heading", { name: "Lago", level: 1 }).waitFor()
      await page.goBack()
      await page.getByRole("heading", { name: "Horta", level: 1 }).waitFor()
      await page.getByRole("link", { name: "Tarefas" }).first().click()
      await page.getByRole("link", { name: "Todos os projetos" }).click()
      await page.getByRole("heading", { name: "Projetos", level: 1 }).waitFor()
      await page.getByRole("link", { name: /^Lago/ }).waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.deepEqual(errors, [])
      await context.close()

      // On a tablet the project opens beside the tasks, which don't move.
      const tablet = await open(1180, 820, "dark")
      await tablet.page.goto(`${URL}/tarefas`)
      const project = tablet.page.locator(".area").getByRole("link", { name: "Horta" }).last()
      await project.scrollIntoViewIfNeeded()
      const place = await tablet.page.evaluate(() => scrollY)
      await shoot(tablet.page, "tablet")
      await project.click()
      await tablet.page.getByRole("heading", { name: "Horta", level: 1 }).waitFor()
      await tablet.page.getByRole("heading", { name: "Tarefas", level: 1 }).waitFor()
      assert.ok(await tablet.page.evaluate(() => document.querySelector(".second h1").getBoundingClientRect().top) >= 0)
      assert.ok(Math.abs(await tablet.page.evaluate(() => scrollY) - place) <= Math.max(0, place), "It doesn't go down")
      await shoot(tablet.page, "tablet-projeto")
      await tablet.page.locator(".second .back").click()
      await tablet.page.getByRole("heading", { name: "Horta", level: 1 }).waitFor({ state: "detached" })
      assert.deepEqual(tablet.errors, [])
    } finally {
      await browser.close()
      await stop()
    }
  })
}
