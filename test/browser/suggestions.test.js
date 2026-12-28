// Suggestions of the assistant, each with its own buttons and its own result.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, rmSync } from "node:fs"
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
const write = (text, more = {}) => call("POST", "messages", { channel: "notas", text, ...more })
const suggestion = (name, text, ...labels) => ({ key: `action:${name}`, text, options: labels.map((label, i) => ({ label, value: `${name}${i || ""}` })) })
const tell = (name, outcome, result = null) => call("PATCH", `questions/action:${name}`, { outcome, result })

// What he tapped, until all of these arrive, in any order.
async function taps(...names) {
  const values = []
  while (values.length < names.length) {
    const { answers } = await call("GET", "inbox?wait=5")
    if (!answers.length) continue
    await call("PUT", "inbox", { messages: [], answers: answers.map(({ key }) => key), stops: [] })
    values.push(...answers.map(({ value }) => value))
  }
  assert.deepEqual(values.sort(), names.sort())
}

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

const NEWS = "🔥 **Precisa de atenção**\n\n- **Conta da feira, R$ 45,00**, vence em 10/02.\n\n📋 **Resto:** o que já estava organizado foi para o Recibos."
const LONG = "📝 Criar tarefa em Finanças para segunda, 10/02/2027"

for (const type of [ chromium, webkit ]) {
  test(`runs suggestions in ${type.name()}`, { timeout: 240000 }, async () => {
    await serve()
    await run("chat:channel[notas,Notas]")
    await run(`chat:access[${join(dir, "access")}]`)
    await call("GET", "inbox")
    const browser = await type.launch()
    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", hasTouch: true, isMobile: true, reducedMotion: "reduce", serviceWorkers: "block" })
      const page = await context.newPage()
      const errors = errorsIn(page)
      const ANSWERS = "**/api/v1/questions/*/answer"
      const talk = page.getByRole("log")
      const about = (text) => page.locator(".offers li", { hasText: text })
      const button = (name) => page.getByRole("button", { name, exact: true })
      const place = async (part) => Math.round((await part.boundingBox()).y)
      const says = (part, text) => part.getByText(text, { exact: true }).waitFor()
      const fits = async () => assert.deepEqual(await page.evaluate(() => [ ...document.querySelectorAll(".talk *") ]
        .filter((part) => !part.closest(".visually-hidden") && part.getBoundingClientRect().right > innerWidth - 15).map(({ outerHTML }) => outerHTML.slice(0, 80))), [])
      const shot = async (name) => {
        if (!shots) return
        for (const colorScheme of [ "light", "dark" ]) {
          await page.emulateMedia({ colorScheme })
          await page.waitForTimeout(150)
          await page.screenshot({ path: join(shots, `${type.name()}-${name}-${colorScheme}.png`) })
        }
      }

      await write(NEWS, { questions: [
        suggestion("feira", "**Pagar a feira.** Cria a tarefa em Finanças, com a data do vencimento.", "📝 Criar tarefa para 10/02"),
        suggestion("filtro", "**Contas da feira.** Um filtro manda as próximas, e esta, para o Recibos.", "🏷 Criar filtro da feira"),
        suggestion("conta", "**Pendente desde ontem.** A biblioteca fecha a conta em 21/02. Cria a tarefa de entrar nela.", "📝 Criar tarefa para 20/02")
      ] })
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas/ }).click()
      const [ feira, filtro, conta ] = [ "Pagar a feira", "Contas da feira", "Pendente desde ontem" ].map(about)
      await conta.waitFor()
      await fits()
      await shot("1-open")

      // Three quick taps, each one shown before the server knows of it.
      let release
      const held = new Promise((resolve) => { release = resolve })
      await page.route(ANSWERS, async (route) => { await held; await route.continue() })
      const before = await Promise.all([ feira, filtro, conta ].map(place))
      await button("📝 Criar tarefa para 10/02").tap()
      await says(feira, "Fazendo…")
      assert.equal(await page.locator(".offers button").count(), 2)
      await button("🏷 Criar filtro da feira").tap()
      await button("📝 Criar tarefa para 20/02").tap()
      await eventually(async () => await page.getByText("Fazendo…").count() === 3, 1000)
      release()
      await taps("feira", "filtro", "conta")
      await page.unroute(ANSWERS)

      // Each one ends by itself, and the next ones stay in their places.
      await tell("filtro", "running")
      await tell("feira", "done", "Tarefa criada em Finanças, para 10/02")
      await tell("conta", "failed", "A nota mudou agora há pouco. Nada foi criado.")
      await says(feira, "✓ Tarefa criada em Finanças, para 10/02")
      await says(conta, "A nota mudou agora há pouco. Nada foi criado.")
      await says(filtro, "Fazendo…")
      assert.deepEqual(await Promise.all([ feira, filtro, conta ].map(place)), before)
      await shot("2-after")

      // Tried again with a keyboard, which stays in the same place.
      const again = button("Tentar de novo")
      assert.match(await page.locator(".talk").ariaSnapshot(), /button "Tentar de novo"/)
      assert.match(await again.evaluate((element) => document.getElementById(element.getAttribute("aria-describedby")).textContent), /^Pendente desde ontem/)
      await again.focus()
      await page.keyboard.press("Enter")
      await says(conta, "Fazendo…")
      assert.match(await page.evaluate(() => document.activeElement.textContent), /^Pendente desde ontem/)
      await taps("conta")
      await tell("conta", "failed", "A nota mudou agora há pouco. Nada foi criado.")
      await again.waitFor()
      await again.tap()
      await taps("conta")
      await tell("conta", "done")
      // Without a result, the label says what was done.
      await says(conta, "✓ 📝 Criar tarefa para 20/02")
      await tell("filtro", "done", "Filtro criado")
      await says(filtro, "✓ Filtro criado")

      // A pair, one that isn't worth anything anymore, and a question of today.
      await write("", { questions: [
        suggestion("lista", "**Newsletter do Fulano.** Ninguém abre há três meses. Senha: ||segredo||", "Sair da lista", "Arquivar"),
        suggestion("luz", "**Pagar a luz.** Cria a tarefa.", "Criar tarefa"),
        suggestion("agua", "**Pagar a água.** Cria a tarefa.", "Criar tarefa")
      ] })
      await write("Posso publicar?", { question: { key: "clarify:1", options: [ { label: "Publicar", value: "yes", style: "primary" }, { label: "Ainda não", value: "no" } ] } })
      const lista = about("Newsletter do Fulano"), luz = about("Pagar a luz"), agua = about("Pagar a água")
      await button("Publicar").waitFor()
      await button("Arquivar").tap()
      await taps("lista1")
      assert.equal(await lista.getByRole("button", { name: "Sair da lista" }).count(), 0)
      await tell("lista", "failed", "O Gmail não respondeu.")
      await lista.getByRole("button", { name: "Sair da lista" }).waitFor()
      assert.equal(await lista.getByRole("button", { name: "Arquivar" }).count(), 1)
      assert.equal(await again.count(), 0)
      await call("DELETE", "questions/action:luz")
      await says(luz, "Não vale mais")
      assert.equal(await luz.getByRole("button").count(), 0)
      await talk.evaluate((list) => { list.scrollTop = list.scrollHeight })
      await shot("3-others")
      await button("Publicar").tap()
      await taps("yes")
      await page.getByText("✓ Publicar", { exact: true }).waitFor()
      assert.equal(await button("Ainda não").count(), 0)

      // What went wrong is said next to it, without a word about the others.
      await page.route(ANSWERS, (route) => route.abort(), { times: 1 })
      await agua.getByRole("button").tap()
      await agua.getByText(/^Sem conexão com o Lifeboard/).waitFor()
      assert.equal(await page.locator(".talk .problem", { hasText: "Sem conexão" }).count(), 1)
      await eventually(() => agua.getByRole("button").isEnabled())
      await page.route(ANSWERS, async (route) => { await call("DELETE", "questions/action:agua"); await route.continue() }, { times: 1 })
      await agua.getByRole("button").tap()
      await says(agua, "Esta sugestão já foi encerrada.")
      await says(agua, "Não vale mais")

      // Done in another place, without a tap here.
      await write("", { questions: [ suggestion("gas", "**Pagar o gás.** Cria a tarefa.", "Criar tarefa") ] })
      await about("Pagar o gás").waitFor()
      await tell("gas", "done", "Já estava em Finanças")
      await says(about("Pagar o gás"), "✓ Já estava em Finanças")

      // The photo, the text and then the suggestions.
      const picture = await page.evaluate(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 1200, height: 510 })
        const context = canvas.getContext("2d")
        context.fillStyle = "slateblue"
        context.fillRect(0, 0, 1200, 510)
        return canvas.toDataURL("image/jpeg").split(",")[1]
      })
      const key = randomUUID()
      const sent = await fetch(`${URL}/api/v1/attachments/${key}`, { method: "PUT", body: Buffer.from(picture, "base64"), headers: { ...OWNER, "X-Lifeboard": "1", "X-File-Name": "brief.jpg" } })
      assert.equal(sent.status, 201)
      await write("**Bom dia!** Chuva à tarde.\n\n[Abrir o brief completo](https://example.com)", { attachments: [ key ], questions: [
        suggestion("horta", "**Horta** está sem data.", "📅 Marcar para sáb 02/01"), suggestion("fotos", "**Fotos** estão sem data.", "📅 Marcar para seg 25/01")
      ] })
      await about("Fotos").waitFor()
      const brief = page.locator(".bubble").last()
      const parts = await Promise.all([ brief.locator(".photos"), brief.locator(".text"), brief.locator(".offers"), brief.locator("small").last() ].map(place))
      assert.deepEqual(parts, parts.toSorted((a, b) => a - b))
      await page.waitForTimeout(300)
      await fits()
      await shot("4-photo")

      // Many, with labels as long as they get. What he reads stays in its place.
      await write("Tudo de hoje", { questions: Array.from({ length: 25 }, (_, i) => suggestion(`n${i}`, `**Assunto ${i}.** Cria a tarefa em Finanças, com a data do vencimento.`, ...(i % 5 ? [ "Criar tarefa" ] : [ "Arquivar", LONG ]))) })
      await about("Assunto 24.").waitFor()
      for (const width of [ 320, 390 ]) {
        await page.setViewportSize({ width, height: 844 })
        await fits()
        assert.deepEqual(await page.locator(".offers button").evaluateAll((all) => all.filter((button) => button.offsetHeight < 44).length), 0)
        // After the end, which is followed when the size changes.
        await page.waitForTimeout(300)
        await about("Assunto 5.").evaluate((element) => element.scrollIntoView())
        await page.waitForTimeout(100)
        await shot(`5-many-${width}`)
      }
      const next = about("Assunto 6.")
      let at = await place(next)
      await about("Assunto 5.").getByRole("button", { name: LONG }).tap()
      await says(about("Assunto 5."), "Fazendo…")
      assert.equal(await place(next), at, "Two buttons and what takes their place are as tall")
      await taps("n51")
      await tell("n2", "failed", "O Google não respondeu, e nada foi criado. Tente de novo daqui a pouco.")
      await about("Assunto 2.").getByText(/O Google não respondeu/).waitFor()
      await tell("n5", "done", "Tarefa criada")
      await says(about("Assunto 5."), "✓ Tarefa criada")
      assert.equal(await place(next), at)
      // Also when he is almost at the end, where a new message is followed.
      await talk.evaluate((list) => { list.scrollTop = list.scrollHeight - list.clientHeight - 90 })
      await page.waitForTimeout(200)
      at = await place(about("Assunto 23."))
      await tell("n23", "done", "Outra tarefa criada")
      await says(about("Assunto 23."), "✓ Outra tarefa criada")
      await page.waitForTimeout(200)
      assert.equal(await place(about("Assunto 23.")), at)
      await write("Só isso.")
      await page.getByText("Só isso.", { exact: true }).waitFor()
      await eventually(() => talk.evaluate((list) => list.scrollHeight - list.scrollTop - list.clientHeight < 2))

      // The list says the first one, and the search finds them all.
      await write("", { questions: [ suggestion("um", "**Renovar o passaporte.** Vence em março.", "Criar tarefa"), suggestion("dois", "**Trocar a lâmpada.** Código: ||segredo||", "Criar tarefa") ] })
      await about("Trocar a lâmpada").waitFor()
      await page.getByRole("link", { name: "Conversas" }).first().click()
      await page.getByRole("link", { name: /Notas.*Renovar o passaporte\. Vence em março\./ }).waitFor()
      await page.goto(`${URL}/busca`)
      const field = page.getByRole("searchbox")
      await field.fill("lampada")
      await page.locator(".results a", { hasText: "Trocar a lâmpada. Código: ▒▒▒" }).waitFor()
      await field.fill("segredo")
      await page.getByText("Nada encontrado com “segredo”").waitFor()

      // Without a connection they can be read, and not tapped.
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas/ }).click()
      await about("Trocar a lâmpada").waitFor()
      await stop()
      await eventually(() => about("Trocar a lâmpada").getByRole("button", { name: "Criar tarefa" }).isDisabled(), 20000)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
