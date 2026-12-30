// Talks to a made-up assistant, which uses Lifeboard the way the real one does.
import { after, test } from "node:test"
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

const assistant = () => {
  const headers = { Authorization: `Bearer ${readFileSync(join(dir, "access"), "utf8")}`, "Content-Type": "application/json" }
  const call = async (method, path, body) => {
    const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: body && JSON.stringify(body) })
    assert.ok(response.ok, `${method} ${path}: ${response.status}`)
    return response.status === 204 ? null : response.json()
  }
  return {
    call,
    async next(kind) {
      for (;;) {
        const news = await call("GET", "inbox?wait=5")
        if (!news[kind].length) continue
        await call("PUT", "inbox", { messages: news.messages.map(({ id }) => id), answers: news.answers.map(({ key }) => key), stops: news.stops })
        return news[kind]
      }
    },
    write: async (text, more = {}) => (await call("POST", "messages", { channel: "notas", text, ...more })).id
  }
}

for (const type of [ chromium, webkit ]) {
  test(`talks to the assistant in ${type.name()}`, { timeout: 180000 }, async () => {
    await serve()
    await run("chat:channel[notas,Notas]")
    await run("chat:channel[blog,Blog]")
    await run(`chat:access[${join(dir, "access")}]`)
    const dobby = assistant()
    const browser = await type.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", hasTouch: true, isMobile: true })
      const page = await context.newPage()
      const errors = errorsIn(page)
      await page.goto(URL)
      await page.getByRole("link", { name: "Conversas" }).click()
      await page.getByRole("link", { name: /Notas/ }).click()
      const field = page.getByRole("textbox", { name: "Mensagem para Notas" })
      const text = (value) => page.getByText(value, { exact: true })

      await dobby.call("GET", "inbox")
      // Enter starts a new line, and with Command it sends.
      await field.fill("Anota um café")
      await field.press("Enter")
      await field.pressSequentially("às 8h")
      await field.press("Meta+Enter", { timeout: 5000 })
      await eventually(async () => await field.inputValue() === "", 3000)
      const [ message ] = await dobby.next("messages")
      assert.deepEqual([ message.channel, message.text ], [ "notas", "Anota um café\nàs 8h" ])
      await eventually(async () => await field.inputValue() === "", 3000)

      // The answer shows up while it is written.
      await dobby.call("PATCH", "channels/notas", { working: true })
      await page.getByText("Dobby está trabalhando").waitFor()
      const started = Date.now()
      const id = await dobby.write("Regis", { writing: true })
      await text("Regis").waitFor()
      assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`)
      await page.getByRole("button", { name: "Parar" }).click()
      assert.equal((await dobby.next("stops"))[0].channel, "notas")
      await dobby.call("PATCH", `messages/${id}`, { text: "Registrado **às 8h**. <img src=x onerror=alert(1)>", writing: false })
      await dobby.call("PATCH", "channels/notas", { working: false })
      await page.getByText("às 8h", { exact: true }).waitFor()
      assert.equal(await page.locator(".talk img").count(), 0)

      // Buttons.
      await dobby.write("Posso publicar?", { question: { key: "clarify:1", options: [ { label: "Publicar", value: "0", style: "primary" }, { label: "Ainda não", value: "1" } ] } })
      await page.getByRole("button", { name: "Publicar" }).click()
      assert.equal((await dobby.next("answers"))[0].value, "0")
      await text("✓ Publicar").waitFor()
      assert.equal(await page.getByRole("button", { name: "Ainda não" }).count(), 0)

      // The field stays above the tabs, and the last message above the field.
      for (let i = 0; i < 25; i += 1) await dobby.write(`Linha ${i}`)
      await text("Linha 24").waitFor()
      await page.waitForTimeout(300)
      const [ last, input, tabs ] = await Promise.all([ text("Linha 24"), field, page.locator("nav") ].map((part) => part.boundingBox()))
      assert.ok(last.y + last.height <= input.y, `${last.y} ${input.y}`)
      assert.ok(input.y + input.height <= tabs.y, `${input.y} ${tabs.y}`)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

      // Seen here, not in the other channel.
      await dobby.write("Rascunho pronto", { channel: "blog" })
      await page.getByRole("link", { name: "Conversas" }).first().click()
      const unread = page.getByRole("link", { name: /Blog.*Rascunho pronto.*Não lidas: 1/ })
      await unread.waitFor()
      assert.doesNotMatch(await page.getByRole("link", { name: /Notas/ }).innerText(), /Não lidas/)

      // Found in the search, and opened in its place.
      await page.goto(`${URL}/busca`)
      await page.getByRole("searchbox").fill("registrado")
      await page.locator(".results a", { hasText: "Registrado" }).click()
      await page.locator(`#message-${id}.revealed`).waitFor()

      // The other way around, only on this device, also after opening it again.
      const choice = page.getByRole("switch", { name: "Enviar com Enter" })
      const back = page.url()
      await page.goto(`${URL}/aparelho`)
      await page.getByText("Enter pula a linha, e ⌘ + Enter envia.").waitFor()
      assert.equal(await choice.isChecked(), false)
      await choice.click()
      await page.getByText("Enter envia, e Shift + Enter pula a linha.").waitFor()
      if (process.env.SHOTS) for (const colorScheme of [ "light", "dark" ]) {
        await page.emulateMedia({ colorScheme })
        await page.waitForTimeout(400)
        await page.locator("section", { has: choice }).scrollIntoViewIfNeeded()
        await page.screenshot({ path: join(process.env.SHOTS, `${type.name()}-choice-${colorScheme}.png`) })
      }
      await page.goto(back)
      await field.fill("Leite")
      await field.press("Shift+Enter")
      await field.pressSequentially("Pão")
      await field.press("Enter")
      assert.equal((await dobby.next("messages"))[0].text, "Leite\nPão")
      await page.goto(`${URL}/aparelho`)
      await choice.click()
      await page.goto(back)
      await field.fill("Ovos")
      await field.press("Enter")
      assert.equal(await field.inputValue(), "Ovos\n")
      await field.fill("")

      // Without a connection everything can be read, and what he writes is kept.
      await stop()
      await page.reload()
      await field.waitFor()
      await field.fill("Escrita sem internet")
      await page.getByText("Sem conexão. O que você escrever").waitFor({ timeout: 20000 })
      assert.ok(await page.getByRole("button", { name: "Enviar" }).isDisabled())
      await page.reload()
      await field.waitFor()
      assert.equal(await field.inputValue(), "Escrita sem internet")
      await text("Linha 24").waitFor()
      await serve()
      await eventually(() => page.getByRole("button", { name: "Enviar" }).isEnabled(), 30000)
      await page.getByRole("button", { name: "Enviar" }).click()
      assert.equal((await dobby.next("messages"))[0].text, "Escrita sem internet")
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
