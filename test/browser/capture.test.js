// Captures from any screen, answered by a made-up assistant. The button that opens the
// sheet is of the tabs, so here a build made only for this test has one of its own.
import { before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { extname, join } from "node:path"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import { chromium, webkit } from "playwright"
import { build } from "vite"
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
const write = async (text, more = {}) => (await call("POST", "messages", { channel: "notas", text, ...more })).id
const working = (working) => call("PATCH", "channels/notas", { working })
// Takes what is waiting, or only the first ones, as the assistant does.
async function take(most = Infinity) {
  let messages = []
  await eventually(async () => { messages = (await call("GET", "inbox?temporary=1")).messages.slice(0, most); return messages.length })
  await call("PUT", "inbox", { messages: messages.map(({ id }) => id), answers: [], stops: [] })
  return messages
}

// A capture only comes when there is something said about the one before it.
async function takeAll() {
  while ((await call("GET", "inbox?temporary=1")).messages.length) {
    await take()
    await write("Certo.")
  }
}

const saved = async (name) => (await (await fetch(`${URL}/api/v1/changes`, { headers: OWNER })).json()).collections[name].saved.sort((a, b) => a.id - b.id)
const his = async () => (await saved("messages")).filter(({ author }) => author === "owner")
const last = async () => (await his()).at(-1)

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

const PHONE = { width: 390, height: 844 }, SIDE = { width: 844, height: 390 }, TABLET = { width: 820, height: 1180 }
const SAMPLE = readFileSync("test/browser/voice.m4a").toString("base64")
const FAKE = { args: [ "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream" ] }
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" }

const opener = {
  name: "opener",
  transform: (code, id) => id.endsWith("web/src/main.ts") ? `import { capture } from "./lib/capture.svelte"\n${code}
    const opener = Object.assign(document.createElement("button"), { textContent: "Abrir captura" })
    opener.onclick = () => { capture.open(); window.focused = document.activeElement.tagName }
    document.querySelector("nav").append(opener)` : undefined
}
before(() => build({ configFile: false, logLevel: "error", root: "web", plugins: [ svelte(), opener ], build: { outDir: join(dir, "front"), assetsInlineLimit: 0, modulePreload: { polyfill: false } } }))

function prepare({ sample, fake }) {
  window.blocked = []
  document.addEventListener("securitypolicyviolation", ({ blockedURI }) => window.blocked.push(blockedURI))
  // What an iPhone does when the keyboard opens.
  const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height")
  Object.defineProperty(visualViewport, "height", { get: () => window.keyboardAt ?? real.get.call(visualViewport) })
  if (!fake) return
  // The WebKit of the tests has no microphone: see voices.test.js. Without the name, it
  // would forget the change with the object.
  window.devices = navigator.mediaDevices
  window.devices.getUserMedia = async () => {
    const context = new AudioContext(), sound = context.createOscillator(), out = context.createMediaStreamDestination()
    sound.connect(out)
    sound.start()
    return out.stream
  }
  window.MediaRecorder = class extends EventTarget {
    static isTypeSupported = (type) => type === "audio/mp4"
    state = "inactive"
    start() { this.state = "recording" }
    stop() {
      this.state = "inactive"
      setTimeout(() => {
        const data = new Blob([ Uint8Array.from(atob(sample), (letter) => letter.charCodeAt(0)) ], { type: "audio/mp4" })
        this.dispatchEvent(Object.assign(new Event("dataavailable"), { data }))
        this.dispatchEvent(new Event("stop"))
      })
    }
  }
}

for (const type of [ chromium, webkit ]) {
  test(`captures from any screen in ${type.name()}`, { timeout: 300000 }, async () => {
    await serve()
    await run("chat:channel[geral,Geral]")
    await run("chat:channel[notas,Notas]")
    await run("chat:channel[receitas,Receitas]")
    await run(`chat:access[${join(dir, "access")}]`)
    await call("GET", "inbox?temporary=1")
    const browser = await type.launch(type === chromium ? FAKE : {})
    const errors = []
    const open = async (path = "/", { clock = false } = {}) => {
      const context = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" })
      if (type === chromium) await context.grantPermissions([ "microphone" ], { origin: URL })
      await context.addInitScript(prepare, { sample: SAMPLE, fake: type === webkit })
      await context.route((url) => url.origin === URL && !url.pathname.startsWith("/api/"), async (route) => {
        const request = route.request(), file = join(dir, "front", new globalThis.URL(request.url()).pathname)
        // With the headers of the server, for its security policy.
        if (request.resourceType() === "document") return route.fulfill({ response: await route.fetch(), body: readFileSync(join(dir, "front/index.html")) })
        if (extname(file) && existsSync(file)) return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] })
        return route.continue()
      })
      const page = await context.newPage()
      errors.push(errorsIn(page))
      if (clock) await page.clock.install()
      await page.goto(`${URL}${path}`)
      const button = (name) => page.getByRole("button", { name, exact: true })
      const sheet = page.getByRole("dialog", { name: "Capturar" })
      return {
        page, button, sheet,
        field: page.getByRole("textbox", { name: "O que você quer guardar ou perguntar?" }),
        place: (name) => page.getByRole("radio", { name }),
        toast: page.locator(".toast"),
        chosen: sheet.getByRole("listitem"),
        go: page.locator(".capturing form > .main"),
        show: async () => { await button("Abrir captura").tap(); await sheet.waitFor() },
        closed: () => sheet.waitFor({ state: "detached" })
      }
    }
    const shot = async (page, name, sizes = [ PHONE ]) => {
      for (const size of sizes) {
        await page.setViewportSize(size)
        await page.waitForTimeout(350)
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} is too wide`)
        if (!shots) continue
        for (const colorScheme of [ "light", "dark" ]) {
          await page.emulateMedia({ colorScheme })
          await page.waitForTimeout(100)
          await page.screenshot({ path: join(shots, `${type.name()}-${name}-${size.width}-${colorScheme}.png`) })
        }
        await page.emulateMedia({ colorScheme: "light" })
      }
      await page.setViewportSize(PHONE)
    }
    const all = [ PHONE, SIDE, TABLET ]

    try {
      const { page, button, sheet, field, place, toast, chosen, go, show, closed } = await open()
      const home = page.url()

      // The keyboard of an iPhone needs the focus before the tap ends.
      await show()
      assert.equal(await page.evaluate(() => window.focused), "TEXTAREA")
      assert.ok(await place("Nova conversa").isChecked())
      await shot(page, "01-empty", all)
      for (const [ name, action ] of [ [ "Tarefa", "Criar tarefa" ], [ "Evento", "Criar evento" ], [ "Nova conversa", "Enviar" ] ]) {
        await place(name).tap()
        assert.equal(await go.innerText(), action)
      }
      // Safari doesn't give the focus to what is tapped.
      await place("Nova conversa").focus()
      await page.keyboard.press("ArrowDown")
      await page.getByRole("group", { name: "Canais" }).waitFor()
      await page.keyboard.press("ArrowDown")
      assert.ok(await place("Tarefa").isChecked(), "One group for the keyboard")
      assert.equal(await page.getByRole("group", { name: "Canais" }).count(), 0)
      await go.tap()
      assert.equal(await page.evaluate(() => document.activeElement.tagName), "TEXTAREA", "There is nothing to send")

      // Every way out only closes it, and what he wrote stays, also after closing Lifeboard.
      await field.fill("Quantos litros de água por dia\npara uma jiboia?")
      const ways = [ () => button("Fechar").tap(), () => page.keyboard.press("Escape"), () => page.goBack(), () => page.touchscreen.tap(200, 30) ]
      for (const leave of ways) {
        await leave()
        await closed()
        await page.waitForTimeout(150)
        assert.equal(page.url(), home)
        await show()
        assert.equal(await field.inputValue(), "Quantos litros de água por dia\npara uma jiboia?")
        assert.ok(await place("Nova conversa").isChecked())
      }
      // Giving up on choosing a file isn't giving up on the sheet.
      await sheet.locator("input[type=file]").first().evaluate((input) => input.dispatchEvent(new Event("cancel", { bubbles: true })))
      await page.waitForTimeout(150)
      assert.ok(await sheet.isVisible())
      await page.reload()
      await show()
      assert.equal(await field.inputValue(), "Quantos litros de água por dia\npara uma jiboia?")

      // With the keyboard open, he sees what he writes and the button.
      for (const [ size, height ] of [ [ PHONE, 450 ], [ SIDE, 190 ], [ TABLET, 700 ] ]) {
        await page.setViewportSize(size)
        await page.evaluate((height) => { window.keyboardAt = height; visualViewport.dispatchEvent(new Event("resize")) }, height)
        await page.waitForTimeout(300)
        const [ text, main ] = await Promise.all([ field, go ].map((part) => part.boundingBox()))
        assert.ok(text.y >= 0 && text.y + 30 < main.y, JSON.stringify([ size, text, main ]))
        assert.ok(main.y + main.height <= height, JSON.stringify([ size, main ]))
        if (shots) await page.screenshot({ path: join(shots, `${type.name()}-02-keyboard-${size.width}.png`) })
      }
      await page.evaluate(() => { window.keyboardAt = undefined; visualViewport.dispatchEvent(new Event("resize")) })
      await page.setViewportSize(PHONE)

      // A new conversation opens, and going back leaves it where he was.
      await go.tap()
      await page.waitForURL(/\/conversas\/\d+$/)
      await page.getByRole("log").getByText("para uma jiboia?").waitFor()
      const [ temporary ] = (await saved("channels")).filter(({ kind }) => kind === "temporary")
      assert.equal(page.url(), `${URL}/conversas/${temporary.id}`)
      await page.goBack()
      await eventually(() => page.url() === home)
      await page.getByRole("link", { name: "Início" }).waitFor()
      assert.equal(await sheet.count(), 0)

      // To a channel, without leaving where he is.
      await show()
      assert.equal(await field.inputValue(), "")
      await field.fill("Bolo de fubá com goiabada")
      await place("Canal").tap()
      const list = page.getByRole("group", { name: "Canais" })
      assert.deepEqual(await list.getByRole("button").allInnerTexts(), [ "Geral", "Notas", "Receitas" ])
      await shot(page, "03-channels", all)
      await go.tap()
      await page.getByText("Escolha o canal.").waitFor()
      await list.getByRole("button", { name: "Receitas" }).tap()
      await list.waitFor({ state: "detached" })
      await shot(page, "04-channel")
      await go.tap()
      await toast.getByText("Enviado para Receitas").waitFor()
      await closed()
      assert.equal(page.url(), home)
      const recipes = (await saved("channels")).find(({ name }) => name === "Receitas").id
      assert.deepEqual((({ text, channel_id, intent }) => [ text, channel_id, intent ])(await last()), [ "Bolo de fubá com goiabada", recipes, null ])
      await shot(page, "05-sent", [ PHONE, SIDE ])
      await toast.getByRole("link", { name: "Abrir" }).tap()
      await page.waitForURL(`${URL}/conversas/${recipes}`)
      assert.equal(await toast.count(), 0)
      // The last channel is remembered, but never chosen by itself.
      await page.reload()
      await show()
      assert.ok(await place("Nova conversa").isChecked())
      await place("Receitas").waitFor({ state: "attached" })

      // A task. The answer comes to where he is.
      await takeAll()
      await field.fill("Regar as plantas na sexta")
      await place("Tarefa").tap()
      await shot(page, "06-task")
      await go.tap()
      await toast.getByText("Dobby está criando a tarefa…").waitFor()
      const above = async (part) => {
        // Until it is in its place.
        await page.waitForTimeout(300)
        const [ note, other ] = await Promise.all([ toast.last(), page.locator(part) ].map((part) => part.boundingBox()))
        assert.ok(note.y + note.height <= other.y, `${part}: ${JSON.stringify([ note, other ])}`)
      }
      await above(".conversation form")
      await shot(page, "07-waiting-conversation", [ PHONE, SIDE ])
      await page.getByRole("link", { name: "Tarefas" }).tap()
      await page.getByRole("heading", { name: "Tarefas" }).waitFor()
      await above("nav")
      await shot(page, "08-waiting")
      const task = await last()
      assert.deepEqual([ task.text, task.intent ], [ "Regar as plantas na sexta", "task" ])
      await take()
      await working(true)
      await write("Vou anotar.")
      const answer = await write("**Tarefa criada**\n\nRegar", { writing: true })
      await page.waitForTimeout(700)
      assert.equal(await toast.getByText("Tarefa criada").count(), 0, "It isn't over")
      const waits = new Set()
      page.on("request", (request) => { if (request.url().includes("wait=")) waits.add(request) })
      for (const end of [ "requestfinished", "requestfailed" ]) page.on(end, (request) => waits.delete(request))
      await call("PATCH", `messages/${answer}`, { text: "**Tarefa criada**\n\nRegar as plantas · Casa · sexta, 01/01", writing: false })
      await working(false)
      await toast.getByText("Tarefa criada").waitFor()
      assert.equal(await toast.locator("small").innerText(), "Regar as plantas · Casa · sexta, 01/01")
      await page.waitForTimeout(1000)
      assert.equal(waits.size, 0, "Nothing more to wait for")
      await shot(page, "09-task-made")
      await toast.getByRole("link", { name: "Ver" }).tap()
      await page.locator(`#message-${answer}.revealed`).waitFor()
      assert.equal(await toast.count(), 0)

      // An event that needs an answer first.
      await page.goto(home)
      await show()
      await field.fill("Dentista")
      await place("Evento").tap()
      await field.press("Meta+Enter")
      await toast.getByText("Dobby está criando o evento…").waitFor()
      await take()
      await working(true)
      const question = await write("Em qual **dia** da semana que vem?", { question: { key: "clarify:1", options: [ { label: "Segunda", value: "0" }, { label: "Terça", value: "1" } ] } })
      await toast.getByText("Em qual dia da semana que vem?").waitFor()
      await shot(page, "10-question")
      await toast.getByRole("link", { name: "Responder" }).tap()
      await page.locator(`#message-${question}`).getByRole("button", { name: "Terça" }).tap()
      await eventually(async () => (await call("GET", "inbox?temporary=1")).answers.length === 1)
      await working(false)
      await call("PUT", "inbox", { messages: [], answers: [ "clarify:1" ], stops: [] })

      // Two in a row, and each one gets its own answer.
      for (const text of [ "Comprar ração", "Trocar a lâmpada" ]) {
        await show()
        await field.fill(text)
        await place("Tarefa").tap()
        await go.tap()
        await closed()
      }
      await eventually(async () => await toast.count() === 2)
      await above(".conversation form")
      await take(1)
      await working(true)
      const first = await write("**Tarefa criada**\n\nComprar", { writing: true })
      await page.getByText("Comprar", { exact: true }).waitFor()
      await call("PATCH", `messages/${first}`, { text: "**Tarefa criada**\n\nComprar ração · Casa", writing: false })
      await working(false)
      await toast.first().getByText("Comprar ração · Casa").waitFor()
      await take()
      await page.waitForTimeout(500)
      await toast.last().getByText("Dobby está criando a tarefa…").waitFor()
      await shot(page, "11-two")
      await write("Não achei nenhum projeto para isso.\n\nQuer que eu crie um?")
      await toast.last().getByText("Não achei nenhum projeto para isso.").waitFor()
      assert.equal(await toast.last().locator("small").innerText(), "Quer que eu crie um?")
      // Closed with the button, or swiped.
      await toast.first().getByRole("button", { name: "Fechar aviso" }).tap()
      await eventually(async () => await toast.count() === 1)
      const at = await toast.boundingBox()
      const swipe = async (distance) => {
        await page.mouse.move(at.x + 60, at.y + 20)
        await page.mouse.down()
        await page.mouse.move(at.x + 60 + distance, at.y + 20, { steps: 5 })
        await page.mouse.up()
      }
      await swipe(30)
      await page.waitForTimeout(300)
      assert.equal(await toast.count(), 1)
      await swipe(150)
      await eventually(async () => await toast.count() === 0)

      // The answer is lost, and trying again doesn't make another one.
      await page.goto(home)
      const lose = (address) => page.route(address, async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
      const online = () => eventually(() => go.isEnabled(), 20000)
      const CAPTURES = "**/api/v1/captures", CHANNELS = "**/api/v1/channels"
      let count = (await his()).length
      await show()
      await field.fill("Lavar o carro")
      await place("Tarefa").tap()
      await lose(CAPTURES)
      await go.tap()
      await page.getByText("Não foi enviado. Fica guardado aqui").waitFor()
      await shot(page, "12-not-sent", all)
      await online()
      await go.tap()
      await closed()
      assert.equal((await his()).length, count += 1)
      await toast.getByRole("button", { name: "Fechar aviso" }).tap()

      // The same, but he changes his mind about the place, after closing Lifeboard. The
      // server would answer with the task and he would think that there is a conversation.
      await show()
      await field.fill("Trocar o pneu")
      await place("Tarefa").tap()
      await lose(CAPTURES)
      await go.tap()
      await page.getByText("Não foi enviado. Fica guardado aqui").waitFor()
      await page.reload()
      await show()
      await online()
      await go.tap()
      await page.getByText("A tentativa anterior tinha chegado, e está em Notas.").waitFor()
      await shot(page, "13-had-arrived")
      assert.equal(await field.inputValue(), "Trocar o pneu")
      assert.equal((await his()).length, count += 1)
      await go.tap()
      await page.waitForURL(/\/conversas\/\d+$/)
      assert.equal((await his()).length, count += 1)
      assert.equal((await last()).intent, null)

      // When it never arrived, it goes to the new place, once.
      await show()
      await field.fill("Reunião com a síndica")
      await page.route(CHANNELS, (route) => route.abort(), { times: 1 })
      await go.tap()
      await page.getByText("Não foi enviado. Fica guardado aqui").waitFor()
      await online()
      await place("Evento").tap()
      await go.tap()
      await closed()
      assert.equal((await his()).length, count += 1)
      assert.deepEqual((({ text, intent }) => [ text, intent ])(await last()), [ "Reunião com a síndica", "event" ])
      await toast.getByRole("button", { name: "Fechar aviso" }).tap()

      // He closes the sheet before it ends.
      let answerIt
      await page.route(CAPTURES, async (route) => { await new Promise((resolve) => { answerIt = resolve }); await route.abort() }, { times: 1 })
      await show()
      await field.fill("Podar a roseira")
      await place("Tarefa").tap()
      await go.tap()
      await eventually(() => answerIt)
      assert.equal(await go.innerText(), "Enviando…")
      await button("Fechar").tap()
      await closed()
      answerIt()
      await toast.getByText("Não foi enviado").waitFor()
      await shot(page, "14-failed")
      await toast.getByRole("button", { name: "Abrir" }).tap()
      await sheet.waitFor()
      assert.equal(await field.inputValue(), "Podar a roseira")
      await field.fill("")

      // Files, with a conversation under the sheet that must not get them.
      await online()
      const photo = Buffer.from(await page.evaluate(() => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 800, height: 600 })
        const context = canvas.getContext("2d")
        context.fillStyle = "teal"
        context.fillRect(0, 0, 800, 600)
        return canvas.toDataURL("image/jpeg").split(",")[1]
      }), "base64")
      const [ chooser ] = await Promise.all([ page.waitForEvent("filechooser"), button("Adicionar fotos").tap() ])
      await chooser.setFiles([ { name: "IMG_1.jpeg", mimeType: "image/jpeg", buffer: photo } ])
      const give = (kind, name) => page.evaluate(([ kind, name ]) => {
        const data = new DataTransfer()
        data.items.add(new File([ "abc" ], name, { type: "text/plain" }))
        const event = new Event(kind, { bubbles: true, cancelable: true })
        Object.defineProperty(event, kind === "paste" ? "clipboardData" : "dataTransfer", { value: data })
        document.querySelector(kind === "paste" ? ".capturing textarea" : ".places").dispatchEvent(event)
        return event.defaultPrevented
      }, [ kind, name ])
      assert.ok(await give("paste", "colado.txt"))
      assert.ok(await give("drop", "solto.txt"))
      await eventually(async () => await chosen.count() === 3)
      assert.equal(await page.locator(".conversation .chosen-files").count(), 0)
      await eventually(() => go.isEnabled())
      await field.fill("As flores da varanda")
      await shot(page, "15-files", all)
      await sheet.getByRole("button", { name: "Gravar áudio" }).tap()
      await page.getByText("Um áudio vai sozinho.").waitFor()
      // The files of a try that had arrived are in its message.
      await place("Tarefa").tap()
      await lose(CAPTURES)
      await go.tap()
      await page.getByText("Não foi enviado. Fica guardado aqui").waitFor()
      await online()
      await place("Evento").tap()
      await go.tap()
      await page.getByText("A tentativa anterior tinha chegado, e está em Notas.").waitFor()
      assert.equal(await chosen.count(), 0)
      assert.equal((await his()).length, count += 1)
      assert.deepEqual((await last()).attachments.map(({ name }) => name), [ "IMG_1.jpeg", "colado.txt", "solto.txt" ])
      await field.fill("")

      // A voice: the wave, and he hears it before sending.
      await sheet.getByRole("button", { name: "Gravar áudio" }).tap()
      const drawn = () => sheet.locator(".recording path").getAttribute("d")
      await sheet.locator(".recording").waitFor()
      await page.waitForTimeout(1500)
      assert.ok(await field.isHidden())
      const wave = await drawn()
      await eventually(async () => await drawn() !== wave, 1000)
      await shot(page, "16-recording", all)
      await button("Adicionar fotos").tap()
      await page.getByText("Envie ou descarte o áudio").waitFor()
      // The microphone is never on when he can't see it.
      await button("Fechar").tap()
      await closed()
      await show()
      await page.getByText("A gravação parou quando você fechou a captura.").waitFor()
      await button("Descartar áudio").tap()
      await field.waitFor()
      await sheet.getByRole("button", { name: "Gravar áudio" }).tap()
      await page.waitForTimeout(1600)
      await button("Parar gravação").tap()
      await button("Tocar áudio").tap()
      await eventually(() => sheet.locator("audio").evaluate(({ currentTime }) => currentTime > 0.3))
      await button("Pausar áudio").tap()
      await place("Tarefa").tap()
      await shot(page, "17-recorded", all)
      await page.setViewportSize(SIDE)
      await page.waitForTimeout(300)
      const [ bar, drawing ] = await Promise.all([ ".position", ".wave svg" ].map((part) => sheet.locator(part).first().boundingBox()))
      assert.ok(bar.width - drawing.width < 10, JSON.stringify([ bar, drawing ]))
      assert.ok(await sheet.locator(".places span").evaluateAll((names) => names.every((name) => name.scrollWidth <= name.clientWidth)))
      await page.setViewportSize(PHONE)
      await lose(CAPTURES)
      await go.tap()
      await page.getByText("O áudio não foi enviado.").waitFor()
      await online()
      await go.tap()
      await closed()
      assert.equal((await his()).length, count += 1)
      const { attachments: [ voice ], intent } = await last()
      assert.deepEqual([ voice.kind, intent ], [ "voice", "task" ])
      // Taking a screenshot is refused something too.
      if (!shots) assert.deepEqual(await page.evaluate(() => window.blocked), [])

      // On a tablet the tabs are at the side.
      await page.setViewportSize(TABLET)
      await page.evaluate(() => {
        const sheet = [ ...document.styleSheets ].find(({ href }) => href)
        sheet.insertRule("nav { inset: 0 auto 0 0 !important; width: 5.25rem; flex-direction: column; justify-content: flex-start !important; }", sheet.cssRules.length)
        sheet.insertRule(".conversation { height: 100vh !important; }", sheet.cssRules.length)
      })
      await above(".conversation form")
      const [ note, tabs ] = await Promise.all([ toast.last(), page.locator("nav") ].map((part) => part.boundingBox()))
      assert.ok(note.x >= tabs.x + tabs.width)
      await shot(page, "18-tablet", [ TABLET ])
      await page.context().close()

      // Time passes. An answer leaves by itself, unless he is on it.
      const other = await open("/", { clock: true })
      await takeAll()
      await other.show()
      await other.field.fill("Comprar pilhas")
      await other.place("Tarefa").tap()
      await other.go.tap()
      await other.toast.getByText("Dobby está criando a tarefa…").waitFor()
      await other.page.clock.fastForward(119_000)
      await other.toast.getByText("Dobby está criando a tarefa…").waitFor()
      await other.page.clock.fastForward(2000)
      await other.toast.getByText("O Dobby ainda está trabalhando nisso.").waitFor()
      await shot(other.page, "19-late")
      const [ asked ] = await take()
      assert.equal(await other.toast.getByRole("link", { name: "Ver" }).getAttribute("href"), `/conversas/${(await last()).channel_id}#message-${asked.id}`)
      await write("**Tarefa criada**\n\nComprar pilhas · Casa")
      await other.page.clock.fastForward(61_000)
      await other.toast.getByText("Comprar pilhas · Casa").waitFor()
      await other.toast.getByRole("link", { name: "Ver" }).focus()
      await other.page.clock.fastForward(20_000)
      await other.page.waitForTimeout(200)
      assert.equal(await other.toast.count(), 1)
      await other.page.evaluate(() => document.activeElement.blur())
      await other.page.clock.fastForward(9000)
      await other.page.waitForTimeout(200)
      assert.equal(await other.toast.count(), 1)
      await other.page.clock.fastForward(2000)
      await eventually(async () => await other.toast.count() === 0)

      // Without a connection he can write, and it says why he can't send.
      await other.show()
      await stop()
      await other.field.fill("Escrita sem internet")
      await other.page.clock.fastForward(61_000)
      await other.page.getByText("Sem conexão. O que você escrever fica guardado aqui").waitFor({ timeout: 30000 })
      assert.equal(await other.go.innerText(), "Sem conexão")
      assert.ok(await other.go.isDisabled())
      assert.ok(await other.sheet.getByRole("button", { name: "Gravar áudio" }).isDisabled())
      await shot(other.page, "20-offline", all)
      await serve()
      await eventually(() => other.go.isEnabled(), 30000)
      assert.equal(await other.field.inputValue(), "Escrita sem internet")
      await other.go.tap()
      await other.page.waitForURL(/\/conversas\/\d+$/)
      assert.equal((await last()).text, "Escrita sem internet")
      assert.deepEqual(errors.flat(), [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
