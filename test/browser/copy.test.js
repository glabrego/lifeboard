// The button that copies a block of code in the conversations.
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
  const key = readFileSync(join(dir, "access"), "utf8")
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }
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

const CAPTION = `diário #7

A garden day, tortoise edition: zero running, plenty of lettuce.

📍 Vila Inventada, Brazil
📷 Pinhole Box
01 · Front hole · 20mm (100mm) · f/9.9 · 1/100s · ISO 50

Full post and the whole series: example.com (link in bio)

#daybook #photography #photooftheday`
const COMMAND = "bin/rails db:migrate"
const ADDRESS = `curl https://example.com/${"caminho-comprido/".repeat(8)}`
const block = (code) => `\`\`\`\n${code}\n\`\`\``

for (const type of [ chromium, webkit ]) {
  test(`copies a block of code in ${type.name()}`, { timeout: 180000 }, async () => {
    writeDaily(iso, `## Log\n\n- 08:00 — Atualizei o banco\n  \`\`\`\n  ${COMMAND}\n  \`\`\`\n`)
    await serve()
    await run("chat:channel[notas,Notas]")
    await run(`chat:access[${join(dir, "access")}]`)
    const browser = await type.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", hasTouch: true, isMobile: true })
      if (type === chromium) await context.grantPermissions([ "clipboard-read", "clipboard-write" ])
      // Playwright can't read what WebKit copied. Safari only copies during the tap.
      else await context.addInitScript(() => {
        navigator.clipboard.writeText = async (text) => {
          if (window.event?.type !== "click") throw new DOMException("Not in a tap", "NotAllowedError")
          window.written = text
        }
      })
      const page = await context.newPage()
      const errors = errorsIn(page)
      const copied = () => page.evaluate(() => window.written ?? navigator.clipboard.readText())
      const field = page.getByRole("textbox", { name: "Mensagem para Notas" })
      const last = page.locator(".bubble").last()
      const button = last.getByRole("button", { name: /^Copia/ })
      const said = last.getByRole("status")
      // Where the last block and its button are, inside the message.
      const places = () => last.evaluate((bubble) => {
        const top = bubble.getBoundingClientRect().top
        return [ "pre", "button" ].map((name) => {
          const box = bubble.querySelector(name).getBoundingClientRect()
          return { left: box.left, right: box.right, top: box.top - top, bottom: box.bottom - top }
        })
      })
      // Not locator.tap(), which would scroll to the button by itself.
      const tap = async (target) => {
        const { x, y, width, height } = await target.boundingBox()
        await page.touchscreen.tap(x + width / 2, y + height / 2)
      }
      const scrolled = () => page.locator(".talk").evaluate(({ scrollTop }) => scrollTop)
      const focused = () => page.evaluate(() => document.activeElement.tagName)

      for (let i = 0; i < 12; i += 1) await write(`Linha ${i}`)
      await write(`Legenda para o Instagram:\n${block(CAPTION)}`)
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas/ }).click()
      await button.waitFor()
      await page.waitForTimeout(400)
      await shoot(page, `${type.name()}-caption`)

      // The keyboard stays as it was: closed the first time, and open the second.
      for (const focus of [ "BODY", "TEXTAREA" ]) {
        if (focus === "TEXTAREA") await field.focus()
        const before = await scrolled()
        assert.ok(before > 0)
        assert.equal(await button.innerText(), "Copiar")
        await tap(button)
        await eventually(async () => await button.innerText() === "Copiado", 1500)
        assert.equal(await said.textContent(), "Copiado")
        assert.equal(await copied(), CAPTION)
        assert.equal(await focused(), focus)
        assert.equal(await scrolled(), before)
        if (focus === "BODY") await shoot(page, `${type.name()}-copied`)
        await eventually(async () => await button.innerText() === "Copiar", 4000)
        assert.equal(await said.textContent(), "")
      }

      // Below a long text, beside a short one, and never over it.
      const apart = async () => {
        const [ text, copy ] = await places()
        assert.ok(copy.bottom - copy.top >= 44 && copy.right - copy.left >= 44, JSON.stringify(copy))
        assert.ok(copy.top >= text.bottom || copy.left >= text.right, JSON.stringify([ text, copy ]))
        assert.ok(copy.right <= 390)
        assert.ok(await last.locator("pre").evaluate((pre) => pre.scrollWidth <= pre.clientWidth))
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        return copy.top >= text.bottom ? "below" : "beside"
      }
      assert.equal(await apart(), "below")
      await write(`Rode isto:\n${block(ADDRESS)}`)
      await last.getByText("curl").waitFor()
      assert.equal(await apart(), "below")
      await write(`Agora rode isto:\n${block(COMMAND)}`)
      await last.getByText(COMMAND).waitFor()
      assert.equal(await apart(), "beside")
      assert.ok((await last.locator(".copyable").boundingBox()).height <= 48)
      await page.waitForTimeout(400)
      await shoot(page, `${type.name()}-command`)
      const still = await places()
      await tap(button)
      await eventually(async () => await button.innerText() === "Copiado", 1500)
      assert.equal(await copied(), COMMAND)
      assert.deepEqual(await places(), still)

      // Half a block isn't offered, and nothing moves when the rest arrives.
      for (const code of [ COMMAND, CAPTION ]) {
        const id = await write(`Escrevendo:\n\`\`\`\n${code.slice(0, 15)}`, { writing: true })
        await last.getByText("Escrevendo:").waitFor()
        await last.getByText(code.slice(0, 11)).waitFor()
        assert.ok(await button.isDisabled())
        await call("PATCH", `messages/${id}`, { text: `Escrevendo:\n\`\`\`\n${code}`, writing: true })
        await eventually(async () => await last.locator("pre").textContent() === code)
        assert.ok(await button.isDisabled())
        const before = await places()
        if (code === CAPTION) await shoot(page, `${type.name()}-writing`)
        await call("PATCH", `messages/${id}`, { text: `Escrevendo:\n${block(code)}`, writing: false })
        await eventually(() => button.isEnabled())
        assert.deepEqual(await places(), before)
      }

      // Refused, it says so, and the text can be selected.
      await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new DOMException("No", "NotAllowedError")) })
      await tap(button)
      await last.getByRole("alert").getByText("Não deu para copiar. Selecione o texto e copie.").waitFor()
      assert.equal(await button.innerText(), "Copiar")
      assert.equal(await last.locator("pre").evaluate((pre) => {
        getSelection().selectAllChildren(pre)
        return getSelection().toString()
      }), CAPTION)
      await page.evaluate(() => getSelection().removeAllRanges())
      await shoot(page, `${type.name()}-refused`)

      // The log of the vault stays as it was, and the address for Google is copied by the same button.
      await page.goto(URL)
      await page.locator(".log pre").getByText(COMMAND).waitFor()
      assert.equal(await page.getByRole("button", { name: "Copiar" }).count(), 0)
      await page.goto(`${URL}/aparelho`)
      await page.getByRole("button", { name: "Copiar endereço" }).tap()
      await page.getByRole("button", { name: "Copiado" }).waitFor()
      assert.equal(await copied(), await page.locator(".address").innerText())
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
