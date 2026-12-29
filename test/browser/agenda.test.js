// Connects Lifeboard to a made-up Google, and reads and edits events in real
// browsers.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { rmSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, OWNER, PORT, serve, stop, URL } from "./support.js"

const GOOGLE = `http://127.0.0.1:${PORT + 100}`
env.LIFEBOARD_GOOGLE_URL = GOOGLE

const google = (path, options = {}) => fetch(`${GOOGLE}/calendar/v3/${path}`, { ...options, headers: { authorization: "Bearer made-up-access" } })
const dentist = "calendars/dona%40example.com/events/dentista"

async function startGoogle() {
  const running = spawn("bundle", [ "exec", "ruby", "test/support/fake_google.rb", String(PORT + 100) ], { stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
  after(() => running.kill("SIGKILL"))
  await eventually(async () => (await google("users/me/calendarList")).ok, 30000)
  return () => new Promise((resolve) => { running.once("exit", resolve); running.kill("SIGKILL") })
}

// As Tailscale Serve sends it, which fetch() doesn't allow.
const settingsAt = (host) => new Promise((resolve, reject) => {
  request({ port: PORT, host: "127.0.0.1", path: "/api/v1/google", headers: { ...OWNER, host, "x-forwarded-host": host, "x-forwarded-proto": "https" } }, async (response) => {
    resolve(JSON.parse((await response.toArray()).join("")))
  }).on("error", reject).end()
})

for (const browserType of [ chromium, webkit ]) {
  test(`shows and edits events in ${browserType.name()}`, { timeout: 180000 }, async () => {
    const stopGoogle = await startGoogle()
    await serve()
    const browser = await browserType.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "America/Sao_Paulo", locale: "pt-BR", extraHTTPHeaders: OWNER })
      const page = await context.newPage()
      const errors = errorsIn(page)
      let asked = 0
      page.on("request", (sent) => { if (sent.url().endsWith("/api/v1/google")) asked += 1 })
      const heading = (name) => page.getByRole("heading", { name, exact: true, level: 1 })
      const button = (name) => page.getByRole("button", { name, exact: true })
      const events = page.locator(".calendar > section")
      const today = events.locator(".events a")
      const cell = page.locator(".month [aria-current=date]")
      const taken = () => cell.locator("small").innerText()
      const settle = () => page.waitForTimeout(400)

      // The address keeps the port, which Google compares exactly.
      assert.equal((await settingsAt("localhost:8443")).redirect_uri, "https://localhost:8443/api/v1/google/callback")

      // He saves the client, changes his mind once, and authorizes.
      await page.goto(`${URL}/aparelho`)
      await page.getByText(`https://localhost:${PORT}/api/v1/google/callback`).waitFor()
      await page.getByLabel("ID do cliente").fill("made-up-client")
      await page.getByLabel("Chave secreta do cliente").fill("made-up-secret")
      await button("Salvar").click()
      await button("Autorizar no Google").click()
      await page.getByRole("link", { name: "Recusar" }).click()
      await page.getByText("Você não autorizou o acesso").waitFor()
      assert.equal(new globalThis.URL(page.url()).search, "")
      await button("Autorizar no Google").click()
      await page.getByRole("link", { name: "Permitir" }).click()
      await page.getByText("Atualizado em").waitFor({ timeout: 30000 })
      assert.deepEqual(await page.locator(".google li input[type=checkbox]").evaluateAll((boxes) => boxes.map((box) => box.checked)), [ true, true, true, true, false ])
      assert.ok(!(await page.content()).includes("made-up-secret"))
      assert.ok(asked < 25, `asked for the settings ${asked} times`)

      const name = page.getByLabel("Nome da agenda dona@trabalho.example.com")
      await name.fill("Trabalho")
      await name.press("Tab")
      await page.getByLabel("Nome da agenda Trabalho").waitFor()

      // Events have their own tab, and are counted on the home screen, beside the tasks.
      await page.getByRole("link", { name: "Início" }).click()
      await page.locator(".today a[href='/tarefas']").waitFor()
      await page.locator(".today a", { hasText: "10 compromissos" }).click()
      await heading("Calendário").waitFor()
      await settle()
      assert.equal(await today.count(), 10)
      assert.match(await today.first().innerText(), /dia todo\s+Visita da Beltrana\s+Pessoal/)
      assert.equal(await today.filter({ hasText: "Ocupado" }).count(), 7)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

      // 08:00-08:40, 09:30-09:45, 10:45-12:00, 14:00-15:00, 16:00-17:30 and 19:00-20:00,
      // once each, and the visit of the whole day is only a mark.
      await events.getByText("5h40 de compromissos").waitFor()
      assert.deepEqual([ await taken(), await cell.getAttribute("data-level") ], [ "6h", "3" ])
      assert.match(await cell.getAttribute("class"), /whole/)
      assert.match(await cell.getAttribute("aria-label"), /, 5h40 de compromissos, 10 compromissos$/)

      // Another day, in another month, is still there when he comes back from an event.
      const month = page.locator(".turn-month h2")
      const now = await month.innerText()
      await button("Próximo mês").click()
      assert.notEqual(await month.innerText(), now)
      assert.equal(await today.count(), 10)
      await page.locator(".month button:not(.other)", { has: page.locator("small") }).first().click()
      const chosen = await events.locator("h2").innerText()
      await today.first().click()
      await page.getByRole("link", { name: "Calendário" }).first().click()
      await heading("Calendário").waitFor()
      await settle()
      assert.deepEqual([ await events.locator("h2").innerText(), await month.innerText() === now ], [ chosen, false ])
      await button("Hoje").click()
      assert.deepEqual([ await today.count(), await month.innerText() ], [ 10, now ])

      // After another screen, it is today again.
      await button("Próximo mês").click()
      await page.getByRole("link", { name: "Tarefas" }).click()
      await heading("Tarefas").waitFor()
      assert.equal(await page.locator(".events").count(), 0)
      await page.getByRole("link", { name: "Calendário" }).click()
      await heading("Calendário").waitFor()
      assert.equal(await month.innerText(), now)
      await settle()

      // A title is for the whole series.
      await today.filter({ hasText: "10:45" }).click()
      await heading("Ocupado").waitFor()
      assert.equal(await page.locator("nav a[aria-current]").innerText(), "Calendário")
      const work = new globalThis.URL(page.url()).pathname
      await button("Editar").click()
      await page.getByLabel("Título").fill("Reunião do time")
      await page.getByLabel("Nota").fill("Levar a pauta")
      await button("Salvar").click()
      await heading("Reunião do time").waitFor()
      await page.getByText("Levar a pauta").waitFor()
      await page.goBack()
      await settle()
      const series = events.locator("a", { hasText: "Reunião do time" })
      assert.equal(await series.count(), 1)
      const another = page.locator(".month button:enabled:not([aria-pressed=true])", { has: page.locator("small") }).first()
      await another.click()
      assert.equal(await series.count(), 1)
      await button("Hoje").click()

      // One day can be different, and go back to being like the others.
      await today.filter({ hasText: "10:45" }).click()
      await heading("Reunião do time").waitFor()
      await button("Editar").click()
      await page.getByLabel("Só neste dia").check()
      await page.getByLabel("Título").fill("Retrospectiva")
      await button("Salvar").click()
      await heading("Retrospectiva").waitFor()
      await page.goBack()
      await settle()
      assert.equal(await series.count(), 0)
      await another.click()
      assert.equal(await series.count(), 1)
      await button("Hoje").click()
      await today.filter({ hasText: "Retrospectiva" }).click()
      await button("Editar").click()
      await button("Remover o que escrevi").click()
      await heading("Reunião do time").waitFor()
      await page.goBack()
      await settle()

      // His own events are changed in Google.
      await today.filter({ hasText: "Dentista" }).click()
      await heading("Dentista").waitFor()
      await settle()
      await button("Editar").click()
      await page.getByText("Os convidados recebem um aviso").waitFor()
      const start = page.getByLabel("Começo")
      const before = await start.inputValue()
      assert.match(before, /T08:00$/)
      await start.fill(before.replace("T08:00", "T09:00"))
      assert.match(await page.getByLabel("Fim").inputValue(), /T09:40$/)
      await page.getByLabel("Título").fill("Dentista da Beltrana")
      await button("Salvar").click()
      await heading("Dentista da Beltrana").waitFor()
      await page.getByText("09:00 às 09:40").waitFor()
      const changed = await (await google(dentist)).json()
      assert.equal(changed.summary, "Dentista da Beltrana")
      assert.equal(changed.start.timeZone, "America/Sao_Paulo")

      // Someone changes it there while the form is open: nothing is lost.
      await button("Editar").click()
      await page.getByText("Os convidados recebem um aviso").waitFor()
      await page.getByLabel("Título").fill("Dentista às nove")
      await google(dentist, { method: "PATCH", body: JSON.stringify({ location: "Avenida Inventada, 9" }) })
      await button("Salvar").click()
      await page.getByText("mudou no Google enquanto você editava").waitFor()
      await eventually(async () => await page.getByLabel("Lugar").inputValue() === "Avenida Inventada, 9")
      assert.equal(await page.getByLabel("Título").inputValue(), "Dentista às nove")
      assert.equal((await (await google(dentist)).json()).summary, "Dentista da Beltrana")
      await button("Salvar").click()
      await heading("Dentista às nove").waitFor()
      await page.goBack()
      await settle()

      // Someone else's event only takes a note. It is tomorrow, which can be in the next month.
      const tomorrow = await cell.evaluate((day) => { const next = day.nextElementSibling; next?.click(); return Boolean(next) })
      if (!tomorrow) {
        await button("Próximo mês").click()
        await page.locator(".month button:not(.other)").first().click()
      }
      await events.locator("a", { hasText: "Jantar na casa de Fulano" }).click()
      await heading(/^Jantar/).waitFor()
      await button("Editar").click()
      await page.getByText("Outra pessoa organiza").waitFor()
      assert.equal(await page.getByLabel("Título").count(), 0)
      await page.getByLabel("Nota").fill("Levar sobremesa")
      await button("Salvar").click()
      await page.getByText("Levar sobremesa").waitFor()

      // A calendar can stop counting, and its events are still there.
      await page.goto(`${URL}/aparelho`)
      await page.getByLabel("Conta como tempo ocupado: Trabalho").uncheck()
      await eventually(async () => {
        await page.goto(`${URL}/calendario`)
        return await taken() === "2h"
      })
      assert.equal(await today.count(), 10)

      // Everything can be read without the server, but not changed.
      await stop()
      await page.goto(`${URL}${work}`)
      await heading("Reunião do time").waitFor()
      await page.getByText("Para editar, é preciso ter conexão").waitFor()
      assert.ok(await button("Editar").isDisabled())
      await page.goto(`${URL}/aparelho`)
      await page.getByText("Para ver e mudar estas configurações").waitFor()

      // Disconnecting takes the events away.
      await serve()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      page.once("dialog", (dialog) => dialog.accept())
      await button("Desconectar").click()
      await button("Autorizar no Google").waitFor()
      await page.goto(`${URL}/calendario`)
      await heading("Calendário").waitFor()
      await eventually(async () => await events.count() === 0)
      await page.getByRole("link", { name: "Conectar em Aparelho" }).waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
      await stopGoogle()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
