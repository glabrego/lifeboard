// Creates, renames and deletes channels, and talks in temporary conversations, with a
// made-up assistant.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, OWNER, serve, stop, URL } from "./support.js"

const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})

async function call(method, path, body) {
  const token = readFileSync(join(dir, "access"), "utf8")
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
  const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.status === 204 ? null : response.json()
}
const write = (channel, text, more = {}) => call("POST", "messages", { channel, text, ...more })
const copy = async () => (await (await fetch(`${URL}/api/v1/changes`)).json()).collections
const muted = async () => (await (await fetch(`${URL}/api/v1/notifications`, { headers: { ...OWNER, "X-Lifeboard": "1" } })).json()).channels.filter(({ notifies }) => !notifies).map(({ name }) => name)
const channelNamed = async (name) => (await copy()).channels.saved.find((channel) => channel.name === name)

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

const FAKE = { args: [ "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream" ] }
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const TABLET = { width: 820, height: 1180 }
const NOTICE = "Conversa temporária: não vira tarefa, nota nem memória, e some depois de 7 dias sem uso."

for (const type of [ chromium, webkit ]) {
  test(`takes care of channels and temporary conversations in ${type.name()}`, { timeout: 300000 }, async () => {
    await serve()
    await run("chat:channel[notas,Notas]")
    await run("chat:channel[blog,Blog]")
    await run(`chat:access[${join(dir, "access")}]`)
    await call("PUT", "commands", { commands: [ { name: "new", kind: "command", description: "Começa outra conversa", hint: "", aliases: [] } ] })
    const browser = await type.launch(type === chromium ? FAKE : {})
    const open = async (more = {}) => {
      const context = await browser.newContext({ ...PHONE, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...more })
      if (type === chromium) await context.grantPermissions([ "microphone" ], { origin: URL })
      await context.addInitScript(() => {
        // What an iPhone does when the keyboard opens: only this gets smaller.
        const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height")
        Object.defineProperty(visualViewport, "height", { get: () => window.keyboardAt ?? real.get.call(visualViewport) })
        // Every title that was drawn, even for one frame.
        window.titles = []
        const look = () => {
          const title = document.querySelector("main h1")?.textContent ?? "nothing"
          if (title !== window.titles.at(-1)) window.titles.push(title)
          requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
      })
      return context.newPage()
    }
    try {
      // Requests that go through a service worker can't be stopped by a test.
      const page = await open({ serviceWorkers: "block" })
      const errors = errorsIn(page)
      const button = (name) => page.getByRole("button", { name, exact: true })
      const item = (name) => page.getByRole("menuitem", { name, exact: true })
      const row = (name) => page.getByRole("link", { name })
      const title = (name) => page.getByRole("heading", { level: 1, name, exact: true })
      const dialog = page.getByRole("dialog")
      const path = () => new globalThis.URL(page.url()).pathname
      const drawn = () => page.evaluate(() => window.titles.splice(0, window.titles.length - 1))
      const drafts = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("lifeboard-draft-")))
      const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      const shot = async (name) => {
        await page.waitForTimeout(400)
        await fits()
        if (!shots) return
        for (const colorScheme of [ "light", "dark" ]) {
          await page.emulateMedia({ colorScheme })
          await page.waitForTimeout(100)
          await page.screenshot({ path: join(shots, `${type.name()}-${name}-${colorScheme}.png`) })
        }
        await page.emulateMedia({ colorScheme: "light" })
      }
      const onTablet = async (name) => {
        await page.setViewportSize(TABLET)
        await shot(`${name}-tablet`)
        await page.setViewportSize(PHONE.viewport)
      }
      const list = async () => { await page.goto(`${URL}/conversas`); await title("Conversas").waitFor() }
      // The server gets it, and only the answer is lost.
      const loseAnswer = (address) => page.route(address, async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
      const sent = []
      page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/v1/channels")) sent.push(request.postDataJSON()) })

      // An empty group of temporary ones still says what they are.
      await list()
      await page.getByText("Somem depois de 7 dias sem uso.").waitFor()
      await button("Nova conversa").waitFor()
      assert.deepEqual(await page.locator(".channels strong").allInnerTexts(), [ "Notas", "Blog" ])
      await shot("01-list-empty")

      // A new channel. Escape closes the dialog, and the focus goes back.
      const name = dialog.getByLabel("Nome")
      await button("Novo canal").focus()
      await page.keyboard.press("Enter")
      await name.waitFor()
      assert.ok(await name.evaluate((field) => field === document.activeElement))
      assert.ok(await button("Criar canal").isDisabled())
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "detached" })
      assert.ok(await button("Novo canal").evaluate((element) => element === document.activeElement))

      await button("Novo canal").tap()
      await name.fill("Receitas da casa")
      await dialog.getByLabel("Instruções para o Dobby (opcional)").fill("Guarde aqui as receitas, com o modo de preparo.")
      await shot("02-new-channel")
      await onTablet("02-new-channel")
      // Above the keyboard, also in a small iPhone.
      await page.evaluate(() => { window.keyboardAt = 400; visualViewport.dispatchEvent(new Event("resize")) })
      await button("Criar canal").scrollIntoViewIfNeeded()
      const { y, height } = await button("Criar canal").boundingBox()
      assert.ok(y > 0 && y + height <= 400, `${y} ${height}`)
      await shot("03-new-channel-keyboard")
      await page.evaluate(() => { window.keyboardAt = undefined; visualViewport.dispatchEvent(new Event("resize")) })

      await loseAnswer("**/api/v1/channels")
      await button("Criar canal").tap()
      await dialog.getByRole("alert").waitFor()
      await shot("04-new-channel-failed")
      await drawn()
      await eventually(() => button("Criar canal").isEnabled(), 30000)
      await button("Criar canal").tap()
      await title("Receitas da casa").waitFor()
      assert.deepEqual((await drawn()).filter((text) => text !== "Conversas"), [])
      assert.equal(sent.length, 2)
      assert.deepEqual(sent[1], sent[0])
      const recipes = await channelNamed("Receitas da casa")
      assert.equal((await copy()).channels.saved.length, 3)
      assert.deepEqual([ path(), recipes.kind, recipes.instructions ], [ `/conversas/${recipes.id}`, "channel", "Guarde aqui as receitas, com o modo de preparo." ])

      // The menu, with a finger and with the keyboard.
      const options = button("Opções")
      assert.equal(await options.getAttribute("aria-expanded"), "false")
      await options.tap()
      assert.equal(await options.getAttribute("aria-expanded"), "true")
      await eventually(async () => await item("Silenciar notificações").getAttribute("aria-disabled") === "false")
      assert.deepEqual(await page.getByRole("menuitem").allInnerTexts(), [ "Renomear e instruções", "Silenciar notificações", "Apagar canal" ])
      for (const part of [ options, ...await page.getByRole("menuitem").all() ]) {
        const box = await part.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box))
      }
      await shot("05-menu")
      await page.touchscreen.tap(60, 500)
      await page.getByRole("menu").waitFor({ state: "detached" })
      const focused = () => page.evaluate(() => document.activeElement.textContent.trim())
      await options.focus()
      await page.keyboard.press("Enter")
      await eventually(async () => await focused() === "Renomear e instruções")
      await page.keyboard.press("ArrowUp")
      assert.equal(await focused(), "Apagar canal")
      await page.keyboard.press("ArrowDown")
      await page.keyboard.press("ArrowDown")
      assert.equal(await focused(), "Silenciar notificações")

      // The same choice as in Aparelho, which only has channels.
      await eventually(async () => await item("Silenciar notificações").getAttribute("aria-disabled") === "false")
      await page.keyboard.press("Enter")
      await item("Ativar notificações").waitFor()
      assert.equal(await focused(), "Ativar notificações")
      assert.deepEqual(await muted(), [ "Receitas da casa" ])
      await page.keyboard.press("Escape")
      await page.getByRole("menu").waitFor({ state: "detached" })
      assert.ok(await options.evaluate((element) => element === document.activeElement))

      // Renames, and changes what the assistant follows.
      await page.keyboard.press("ArrowDown")
      await eventually(async () => await focused() === "Renomear e instruções")
      await page.keyboard.press("Enter")
      await name.waitFor()
      assert.equal(await name.inputValue(), "Receitas da casa")
      await name.fill("Receitas")
      await dialog.getByLabel("Instruções para o Dobby (opcional)").fill("Só receitas.")
      await shot("06-rename")
      await page.route("**/api/v1/channels/*", (route) => route.fulfill({ status: 422, json: { error: "invalid" } }), { times: 1 })
      await button("Salvar").tap()
      await dialog.getByText("O nome pode ter até 60 caracteres").waitFor()
      await button("Salvar").tap()
      await title("Receitas").waitFor()
      await dialog.waitFor({ state: "detached" })
      assert.deepEqual([ (await channelNamed("Receitas")).instructions, (await channelNamed("Receitas")).id ], [ "Só receitas.", recipes.id ])

      // Deletes it, with everything in it, and the draft too.
      const ask = async (what) => { await options.tap(); await item(what).tap(); await dialog.waitFor() }
      await ask("Apagar canal")
      await dialog.getByText("Ele ainda não tem mensagens. Não dá para desfazer.").waitFor()
      await button("Cancelar").tap()
      await page.getByRole("textbox").fill("Bolo de milho")
      await button("Enviar").tap()
      await page.locator(".bubble", { hasText: "Bolo de milho" }).waitFor()
      const kept = "daqui e do histórico do Dobby. O que já virou nota, tarefa ou memória continua. Não dá para desfazer."
      await ask("Apagar canal")
      await dialog.getByText(`A mensagem dele some ${kept}`).waitFor()
      await button("Cancelar").tap()
      const key = (await call("GET", "inbox?temporary=1")).messages.at(-1).channel
      await write(key, "Anotei a receita.")
      await page.getByText("Anotei a receita.").waitFor()
      await page.getByRole("textbox").fill("Um rascunho")
      assert.deepEqual(await drafts(), [ `lifeboard-draft-${recipes.id}` ])
      await ask("Apagar canal")
      await dialog.getByRole("heading", { name: "Apagar o canal Receitas?" }).waitFor()
      await dialog.getByText(`As 2 mensagens dele somem ${kept}`).waitFor()
      await dialog.getByText("O que uma automação mandar para ele passa a chegar em Notas.").waitFor()
      await shot("07-delete-channel")
      await page.route("**/api/v1/channels/*", (route) => route.abort(), { times: 1 })
      await button("Apagar canal").tap()
      await dialog.getByRole("alert").waitFor()
      await eventually(() => button("Apagar canal").isEnabled(), 30000)
      await drawn()
      // The news that it is gone comes before the answer, and no empty screen is seen.
      await page.route("**/api/v1/channels/*", async (route) => {
        const response = await route.fetch()
        await new Promise((resolve) => setTimeout(resolve, 1500))
        await route.fulfill({ response })
      }, { times: 1 })
      await button("Apagar canal").tap()
      await title("Conversas").waitFor()
      assert.deepEqual((await drawn()).filter((text) => text !== "Receitas"), [])
      assert.equal(path(), "/conversas")
      await eventually(async () => await row(/Receitas/).count() === 0)
      await eventually(async () => (await drafts()).length === 0)
      assert.equal(await channelNamed("Receitas"), undefined)

      // The main one can't be deleted.
      await row(/Notas/).tap()
      await title("Notas").waitFor()
      await options.tap()
      assert.deepEqual(await page.getByRole("menuitem").allInnerTexts(), [ "Renomear e instruções", "Silenciar notificações" ])
      await shot("08-menu-main")

      // A temporary conversation only exists with its first message. What he writes is kept.
      await list()
      await button("Nova conversa").tap()
      await page.getByText(NOTICE).waitFor()
      const field = page.getByRole("textbox", { name: "Mensagem para Nova conversa" })
      assert.equal(await options.count(), 0)
      await shot("09-new-conversation")
      await onTablet("09-new-conversation")
      await field.pressSequentially("/new")
      await page.waitForTimeout(300)
      assert.equal(await page.getByRole("listbox").count(), 0)
      await field.fill("Como regar uma samambaia?")
      await page.reload()
      await field.waitFor()
      assert.equal(await field.inputValue(), "Como regar uma samambaia?")
      await page.locator("input[type=file]").setInputFiles({ name: "vaso.txt", mimeType: "text/plain", buffer: Buffer.from("Vaso de barro") })
      await eventually(() => button("Enviar").isEnabled())

      sent.length = 0
      await loseAnswer("**/api/v1/channels")
      await button("Enviar").tap()
      await page.getByText("Não foi enviada. Ela fica guardada aqui").waitFor()
      await eventually(() => button("Enviar").isEnabled(), 30000)
      await field.focus()
      await drawn()
      const visits = await page.evaluate(() => history.length)
      await button("Enviar").evaluate((element) => element.click())
      const plant = "Como regar uma samambaia?"
      await title(plant).waitFor()
      await page.locator(".bubble", { hasText: plant }).waitFor()
      assert.deepEqual(sent[1], sent[0])
      assert.deepEqual((await drawn()).filter((text) => text !== "Nova conversa"), [])
      const conversation = await channelNamed(plant)
      assert.deepEqual([ path(), conversation.kind, await page.evaluate(() => history.length) ], [ `/conversas/${conversation.id}`, "temporary", visits ])
      const here = page.getByRole("textbox", { name: `Mensagem para ${plant}` })
      assert.deepEqual([ await here.inputValue(), await here.evaluate((element) => element === document.activeElement) ], [ "", true ])
      assert.deepEqual(await drafts(), [])
      await page.locator(".file", { hasText: "vaso.txt" }).waitFor()
      const temporary = (await call("GET", "inbox?temporary=1")).messages.at(-1).channel
      await write(temporary, "Duas vezes por semana, sem encharcar.")
      await page.getByText("Duas vezes por semana").waitFor()
      await page.getByText(NOTICE).waitFor()
      await here.pressSequentially("/new")
      await page.waitForTimeout(300)
      assert.equal(await page.getByRole("listbox").count(), 0)
      await here.fill("")
      await shot("10-conversation")
      await onTablet("10-conversation")
      await options.tap()
      assert.deepEqual(await page.getByRole("menuitem").allInnerTexts(), [ "Renomear", "Apagar conversa" ])
      await shot("11-menu-temporary")
      await item("Renomear").tap()
      await name.waitFor()
      assert.equal(await dialog.getByRole("textbox").count(), 1)
      await shot("12-rename-temporary")
      await name.fill("Samambaia")
      await button("Salvar").tap()
      await title("Samambaia").waitFor()
      // Back is the list, and not an empty conversation.
      await page.goBack()
      await title("Conversas").waitFor()

      // The voice of the first message, where there is a microphone.
      if (type === chromium) {
        await button("Nova conversa").tap()
        await button("Gravar áudio").tap()
        await page.locator(".recording").waitFor()
        await page.waitForTimeout(1500)
        await button("Enviar").tap()
        await title("Áudio").waitFor()
        await page.getByText("Transcrevendo…").waitFor()
        await list()
        await row(/Áudio/).tap()
        await ask("Apagar conversa")
        await dialog.getByRole("heading", { name: "Apagar a conversa Áudio?" }).waitFor()
        await shot("13-delete-temporary")
        await button("Apagar conversa").tap()
        await title("Conversas").waitFor()
        await eventually(async () => await row(/Áudio/).count() === 0)
      }

      // The newest first, with the days that are left in the place of the preview.
      const texts = [ "Ideias de presente para uma festa com um nome bem comprido", "Quantos gramas tem uma xícara?" ]
      for (const text of texts) {
        await list()
        await button("Nova conversa").tap()
        await field.fill(text)
        await button("Enviar").tap()
        await page.locator(".bubble", { hasText: text }).waitFor()
      }
      const ages = [ [ texts[0], 4.5 ], [ texts[1], 6.5 ] ]
      await run("runner", ages.map(([ text, days ]) => `Message.where(text: ${JSON.stringify(text)}).each { |m| m.update!(sent_at: ${days}.days.ago) }`).join(";"))
      await write(temporary, "E sem sol forte.")
      await write("blog", "O rascunho está pronto para você revisar.")
      await list()
      const about = () => page.locator(".temporary p").allInnerTexts()
      await eventually(async () => (await about()).join() === "some em 7 dias,some em 3 dias,some hoje")
      assert.equal(await page.locator(".temporary strong").first().innerText(), "Samambaia")
      await row(/Samambaia.*Não lidas: 1/).waitFor()
      await shot("14-list")
      await onTablet("14-list")
      await call("PATCH", `channels/${temporary}`, { working: true })
      await eventually(async () => /^Dobby está trabalhando\s*Dobby .+…$/.test((await about())[0]))
      await shot("15-list-working")
      await call("PATCH", `channels/${temporary}`, { working: false })

      // Found in the search, which says what it is, and left out of Aparelho.
      await page.goto(`${URL}/busca`)
      await page.getByRole("searchbox").fill("encharcar")
      await page.locator(".results a", { hasText: "conversa temporária · Samambaia" }).waitFor()
      await shot("16-search")
      await page.goto(`${URL}/aparelho`)
      const switches = page.locator("section", { hasText: "Canais que avisam" }).getByRole("switch")
      await switches.first().waitFor()
      assert.equal(await switches.count(), 2)
      await page.getByText("Canais que avisam").scrollIntoViewIfNeeded()
      await shot("17-device")
      assert.deepEqual(errors, [])

      // Without a connection nothing can be created or changed, and a draft is kept.
      const other = await open()
      await other.goto(`${URL}/conversas`)
      await eventually(() => other.evaluate(() => navigator.serviceWorker.controller !== null))
      await stop()
      await eventually(() => other.getByRole("button", { name: "Nova conversa" }).isDisabled(), 30000)
      assert.ok(await other.getByRole("button", { name: "Novo canal" }).isDisabled())
      if (shots) await other.screenshot({ path: join(shots, `${type.name()}-18-offline-light.png`) })
      await other.getByRole("link", { name: /Samambaia/ }).tap()
      assert.ok(await other.getByRole("button", { name: "Opções" }).isDisabled())
      await other.goto(`${URL}/conversas/nova`)
      const waiting = other.getByRole("textbox", { name: "Mensagem para Nova conversa" })
      await waiting.fill("Para depois")
      await other.reload()
      await waiting.waitFor()
      assert.equal(await waiting.inputValue(), "Para depois")
      await other.getByText("Sem conexão. O que você escrever").waitFor({ timeout: 20000 })
      assert.ok(await other.getByRole("button", { name: "Enviar" }).isDisabled())
      await serve()
      await eventually(() => other.getByRole("button", { name: "Enviar" }).isEnabled(), 30000)
      await other.getByRole("button", { name: "Enviar" }).tap()
      await other.getByRole("heading", { level: 1, name: "Para depois" }).waitFor()
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
