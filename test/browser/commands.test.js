// The list of commands in a conversation, with a made-up assistant that sends them.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, OWNER, serve, stop, URL } from "./support.js"

const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})

async function call(method, path, body) {
  const headers = { Authorization: `Bearer ${readFileSync(join(dir, "access"), "utf8")}`, "Content-Type": "application/json" }
  const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.status === 204 ? null : response.json()
}

const command = (name, description, more = {}) => ({ name, kind: "command", description, hint: "", aliases: [], ...more })
const skill = (name, description) => command(name, description, { kind: "skill" })
const COMMANDS = [
  command("new", "Começa outra conversa", { hint: "[nome]", aliases: [ "reset" ] }),
  command("restart", "Reinicia o assistente depois de terminar o que está fazendo"),
  command("resume", "Volta a uma conversa anterior", { hint: "[nome | número | search <texto>]" }),
  command("status", "Mostra a sessão, o modelo e o que ainda cabe nela, em uma linha comprida demais para um telefone"),
  command("goal", "Define um objetivo", { hint: "[texto | draft <texto> | show | add <critério> | remove <N|all> | pause | resume | clear | status]" }),
  skill("regar-plantas", "Rega as plantas da varanda"),
  skill("ações-da-casa", "Lista o que falta fazer em casa"),
  ...Array.from({ length: 180 }, (_, number) => skill(`receita-${number}`, `Uma receita inventada, a de número ${number}`))
]

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const COMPUTER = { viewport: { width: 1000, height: 800 } }

for (const type of [ chromium, webkit ]) {
  test(`offers the commands in ${type.name()}`, { timeout: 180000 }, async () => {
    await serve()
    await run("chat:channel[notas,Notas]")
    await run(`chat:access[${join(dir, "access")}]`)
    const browser = await type.launch()
    const errors = []
    const open = async (device) => {
      const context = await browser.newContext({ ...device, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo" })
      // What an iPhone does when the keyboard opens: only this gets smaller.
      await context.addInitScript(() => {
        const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height")
        Object.defineProperty(visualViewport, "height", { get: () => window.keyboardAt ?? real.get.call(visualViewport) })
      })
      const page = await context.newPage()
      errors.push(errorsIn(page))
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas/ }).click()
      const field = page.getByLabel("Mensagem para Notas")
      await field.waitFor()
      return { page, field, list: page.getByRole("listbox", { name: "Comandos" }), rows: page.getByRole("option") }
    }
    const names = (rows) => rows.locator("strong").allInnerTexts()
    const sent = async () => (await call("GET", "inbox")).messages.map(({ text }) => text)

    try {
      const phone = await open(PHONE)
      const { page, field, list, rows } = phone

      // Without a list nothing opens.
      await field.pressSequentially("/st")
      assert.equal(await list.count(), 0)
      assert.equal(await field.getAttribute("role"), null)
      await field.fill("")

      await call("PUT", "commands", { commands: COMMANDS })
      await field.pressSequentially("/")
      await list.waitFor()
      assert.equal(await rows.count(), COMMANDS.length)
      assert.deepEqual((await names(rows)).slice(0, 7), [ "/goal", "/new", "/restart", "/resume", "/status", "/ações-da-casa", "/receita-0" ])

      await field.pressSequentially("re")
      await eventually(async () => (await names(rows))[0] === "/restart")
      const [ first ] = await rows.all()
      assert.match(await first.innerText(), /^\/restart\s+Reinicia o assistente/)
      assert.match(await rows.nth(2).innerText(), /skill/)
      assert.ok((await names(rows)).includes("/new"), "Found by its other name")

      // With the keyboard of the iPhone open it still fits, above the field.
      await page.evaluate(() => { window.keyboardAt = 450; visualViewport.dispatchEvent(new Event("resize")) })
      await eventually(async () => { const { y, height } = await field.boundingBox(); return y + height <= 450 })
      const [ box, input, title ] = await Promise.all([ list, field, page.locator(".conversation header") ].map((part) => part.boundingBox()))
      assert.ok(box.height <= 450 * 0.4 + 1 && box.height > 100, `${box.height}`)
      assert.ok(box.y >= title.y + title.height && box.y + box.height <= input.y, JSON.stringify([ title, box, input ]))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.ok(await list.evaluate((list) => list.scrollHeight > list.clientHeight && list.scrollWidth <= list.clientWidth))
      for (const row of (await rows.all()).slice(0, 8)) assert.ok((await row.boundingBox()).height >= 44)

      // A tap writes the name, keeps the keyboard and sends nothing.
      await page.evaluate(() => { window.blurs = 0; document.querySelector("textarea").addEventListener("blur", () => { window.blurs += 1 }) })
      await field.pressSequentially("st")
      await eventually(async () => (await rows.count()) === 1)
      await rows.first().tap()
      await list.waitFor({ state: "detached" })
      assert.equal(await field.inputValue(), "/restart ")
      assert.deepEqual(await page.evaluate(() => [ window.blurs, document.activeElement.tagName, document.activeElement.selectionStart ]), [ 0, "TEXTAREA", 9 ])
      assert.equal(await field.getAttribute("role"), null)
      assert.deepEqual(await sent(), [])

      // It is a draft like any other.
      await page.reload()
      await field.waitFor()
      assert.equal(await field.inputValue(), "/restart ")
      assert.equal(await list.count(), 0)

      // Other texts are left alone, and so is what comes after the name.
      for (const text of [ "/Users/x", "e/ou", "/new depois", "/st\n", "/nada", "oi /st" ]) {
        await field.fill("")
        await field.pressSequentially(text)
        assert.equal(await list.count(), 0, text)
      }
      await field.fill("/re amanhã\ncedo")
      await field.evaluate((field) => field.setSelectionRange(3, 3))
      await list.waitFor()
      const before = (await field.boundingBox()).height
      await rows.filter({ hasText: "/regar-plantas" }).tap()
      await eventually(async () => await field.inputValue() === "/regar-plantas amanhã\ncedo")
      assert.ok(Math.abs((await field.boundingBox()).height - before) < 2)
      assert.equal(await field.evaluate((field) => field.selectionStart), "/regar-plantas ".length)

      // Looking at something else closes it.
      await field.fill("/st")
      await list.waitFor()
      await page.getByRole("heading", { name: "Notas" }).tap()
      await list.waitFor({ state: "detached" })

      // On a phone no command is marked, so Enter starts a new line.
      await field.fill("")
      await field.pressSequentially("/st")
      await list.waitFor()
      assert.equal(await field.getAttribute("aria-activedescendant"), null)
      await field.press("Enter")
      assert.equal(await field.inputValue(), "/st\n")
      await field.fill("")

      // With a real keyboard.
      const computer = await open(COMPUTER)
      {
        const { page, field, list, rows } = computer
        const marked = async () => {
          const id = await field.getAttribute("aria-activedescendant")
          assert.equal(await page.locator("[role=option][aria-selected=true]").getAttribute("id"), id)
          return page.locator(`#${id} strong`).innerText()
        }
        await field.pressSequentially("/re")
        await list.waitFor()
        await page.getByRole("combobox", { name: "Mensagem para Notas", expanded: true }).waitFor()
        assert.equal(await field.getAttribute("aria-controls"), await list.getAttribute("id"))
        await page.getByRole("status").filter({ hasText: /^\d+ comandos$/ }).waitFor({ state: "attached" })
        assert.equal(await marked(), "/restart")
        await field.press("ArrowDown")
        assert.equal(await marked(), "/resume")
        await field.press("ArrowUp")
        await field.press("ArrowUp")
        const last = (await names(rows)).at(-1)
        assert.equal(await marked(), last)
        // The marked one is in sight.
        await eventually(async () => {
          const [ row, box ] = await Promise.all([ rows.last(), list ].map((part) => part.boundingBox()))
          return row.y + row.height <= box.y + box.height + 1
        }, 5000)
        await field.press("ArrowDown")
        await field.press("ArrowDown")
        await field.press("Enter")
        assert.equal(await field.inputValue(), "/resume ")
        assert.deepEqual(await sent(), [])

        await field.fill("")
        await field.pressSequentially("/sta")
        await list.waitFor()
        await field.press("Tab")
        assert.equal(await field.inputValue(), "/status ")
        assert.equal(await page.evaluate(() => document.activeElement.tagName), "TEXTAREA")

        // Escape closes it until something else is typed.
        await field.fill("")
        await field.pressSequentially("/st")
        await list.waitFor()
        await field.press("Escape")
        await list.waitFor({ state: "detached" })
        await field.pressSequentially("a")
        await list.waitFor()

        // Nothing is chosen or sent in the middle of a composition.
        const composing = (key, more) => field.evaluate((field, [ key, more ]) => {
          const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })
          field.dispatchEvent(event)
          return event.defaultPrevented
        }, [ key, more ])
        assert.equal(await composing("Enter", { isComposing: true }), false)
        assert.equal(await composing("Enter", { keyCode: 229 }), false)
        assert.equal(await composing("ArrowDown", { isComposing: true }), false)
        assert.deepEqual([ await field.inputValue(), await marked(), await sent() ], [ "/sta", "/status", [] ])

        // A whole command isn't chosen again. It is sent, by any of its names.
        for (const text of [ "/status", "/reset" ]) {
          await field.fill("")
          await field.pressSequentially(text)
          await list.waitFor()
          await field.press("Meta+Enter")
          await eventually(async () => await field.inputValue() === "")
          assert.equal((await sent()).at(-1), text)
          assert.equal(await list.count(), 0)
        }

        // Each letter is shown at once, even with a long list.
        const slowest = await field.evaluate(async (field) => {
          let slowest = 0
          for (const text of [ "/", "/r", "/re", "/rec", "/re", "/r", "/" ]) {
            field.value = text
            field.setSelectionRange(text.length, text.length)
            const start = performance.now()
            field.dispatchEvent(new InputEvent("input", { bubbles: true }))
            await new Promise((resolve) => setTimeout(resolve))
            document.querySelector("#commands").getBoundingClientRect()
            slowest = Math.max(slowest, performance.now() - start)
          }
          return slowest
        })
        assert.ok(slowest < 200, `${slowest} ms`)
        await field.fill("")
      }

      // A list that changed arrives by itself, and is there without a connection.
      await call("PUT", "commands", { commands: [ ...COMMANDS.slice(0, 7), skill("podar-roseira", "Poda a roseira") ] })
      await eventually(async () => {
        await field.fill("")
        await field.pressSequentially("/podar")
        return await rows.count() === 1
      })
      await stop()
      await page.reload()
      await field.waitFor()
      await field.fill("")
      await field.pressSequentially("/")
      await list.waitFor()
      assert.equal(await rows.count(), 8)
      assert.deepEqual(errors.flat(), [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
