// Photos and files in a conversation, with images made here.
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

// Screenshots only when asked, to look at them.
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

// Only the beginning of one, enough to know what it is.
const movie = Buffer.concat([ Buffer.from([ 0, 0, 0, 24 ]), Buffer.from("ftypmp42\0\0\0\0mp42isom"), Buffer.alloc(9000) ])

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const COMPUTER = { viewport: { width: 1000, height: 800 } }

async function drawn(page, width, height, hue) {
  const data = await page.evaluate(([ width, height, hue ]) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height })
    const context = canvas.getContext("2d")
    const sky = context.createLinearGradient(0, 0, 0, height)
    sky.addColorStop(0, `hsl(${hue} 70% 70%)`)
    sky.addColorStop(1, `hsl(${hue + 60} 60% 30%)`)
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    context.fillStyle = "white"
    context.beginPath()
    context.arc(width / 2, height / 3, Math.min(width, height) / 6, 0, 7)
    context.fill()
    return canvas.toDataURL("image/jpeg", 0.9)
  }, [ width, height, hue ])
  return Buffer.from(data.split(",")[1], "base64")
}
const jpeg = (name, buffer) => ({ name, mimeType: "image/jpeg", buffer })
const pdf = (name) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n${" ".repeat(2_400_000)}`) })

const owner = (path, more = {}) => fetch(`${URL}/api/v1/${path}`, { ...more, headers: { ...OWNER, "X-Lifeboard": "1", ...more.headers } })
const messages = async () => (await (await owner("changes")).json()).collections.messages.saved
const last = async () => (await messages()).reduce((a, b) => a.id > b.id ? a : b)

// What the assistant sent, and maybe a long time ago.
async function fromAssistant(text, files, { old = false } = {}) {
  const keys = []
  for (const { name, buffer } of files) {
    keys.push(randomUUID())
    const response = await owner(`attachments/${keys.at(-1)}`, { method: "PUT", body: buffer, headers: { "X-File-Name": encodeURIComponent(name) } })
    assert.equal(response.status, 201)
  }
  await run("runner", `
    files = Attachment.to_send(${JSON.stringify(keys)})
    files.each { |file| file.original.delete; file.update!(original_deleted_at: Time.current) } if ${old}
    Channel.first.messages.create!(author: "assistant", state: "done", sent_at: Time.current, text: ${JSON.stringify(text)}, attachments: files)
  `)
}

for (const type of [ chromium, webkit ]) {
  test(`sends and shows files in ${type.name()}`, { timeout: 240000 }, async () => {
    await serve()
    await run("chat:channel[notas,Notas]")
    await run(`chat:access[${join(dir, "access")}]`)
    await call("GET", "inbox")
    const browser = await type.launch()
    const asked = { put: [], deleted: [], sent: [] }
    const errors = []
    const open = async (device, more = {}) => {
      const context = await browser.newContext({ ...device, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...more })
      // What an iPhone does when the keyboard opens, and its share sheet.
      await context.addInitScript(() => {
        const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height")
        Object.defineProperty(visualViewport, "height", { get: () => window.keyboardAt ?? real.get.call(visualViewport) })
        window.shared = []
        navigator.canShare = ({ files }) => files.length > 0
        navigator.share = async ({ files }) => {
          if (window.tooLate) { window.tooLate = false; throw new DOMException("", "NotAllowedError") }
          window.shared.push(files.map(({ name, type, size }) => ({ name, type, size })))
        }
      })
      const page = await context.newPage()
      errors.push(errorsIn(page))
      page.on("request", (request) => {
        const key = request.url().match(/attachments\/([0-9a-f-]{36})$/)?.[1]
        if (key) asked[request.method() === "PUT" ? "put" : "deleted"].push(key)
        else if (/channels\/\d+\/messages$/.test(request.url())) asked.sent.push(request.postDataJSON())
      })
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas/ }).click()
      await page.getByLabel("Mensagem para Notas").waitFor()
      return page
    }
    const shot = async (page, name) => {
      if (!shots) return
      for (const colorScheme of [ "light", "dark" ]) {
        await page.emulateMedia({ colorScheme })
        await page.waitForTimeout(150)
        await page.screenshot({ path: join(shots, `${type.name()}-${name}-${colorScheme}.png`) })
      }
      await page.emulateMedia({ colorScheme: "light" })
    }
    // Rows that scroll sideways by themselves are the only thing that may be wider.
    const fits = async (page) => assert.deepEqual(await page.evaluate(() => [ ...document.querySelectorAll("main *") ]
      .filter((part) => !part.closest(".chosen-files li, .visually-hidden") && part.getBoundingClientRect().right > innerWidth + 1).map(({ outerHTML }) => outerHTML.slice(0, 80))), [])

    try {
      // Requests that go through a service worker can't be stopped by a test.
      const page = await open(PHONE, { serviceWorkers: "block" })
      const fail = (address, times) => page.route(address, (route) => route.abort(), { times })
      const FILES = "**/api/v1/attachments/*", MESSAGES = "**/api/v1/channels/*/messages"
      const field = page.getByLabel("Mensagem para Notas")
      const sendButton = page.getByRole("button", { name: "Enviar", exact: true })
      const chosen = page.getByRole("list", { name: "Arquivos da mensagem" }).getByRole("listitem")
      const picker = page.locator("input[type=file]")
      const talk = page.getByRole("log")
      const atEnd = () => talk.evaluate((list) => list.scrollHeight - list.scrollTop - list.clientHeight < 2)
      const wide = await drawn(page, 1600, 1200, 200), tall = await drawn(page, 1200, 1600, 20), square = await drawn(page, 800, 800, 300)

      for (let i = 0; i < 12; i += 1) await call("POST", "messages", { channel: "notas", text: `Linha ${i}\n\noutra` })
      await page.getByText("Linha 11").waitFor()
      await eventually(atEnd)

      // A photo without words, that only arrives on the second try.
      await fail(FILES, 1)
      await page.getByRole("button", { name: "Gravar áudio" }).waitFor()
      const [ chooser ] = await Promise.all([ page.waitForEvent("filechooser"), page.getByRole("button", { name: "Adicionar fotos ou arquivos" }).tap() ])
      assert.ok(chooser.isMultiple())
      await chooser.setFiles([ jpeg("IMG_1.jpeg", wide) ])
      await page.getByText("Enviando os arquivos, falta 1.").waitFor()
      assert.match(await chosen.getByRole("img", { name: "IMG_1.jpeg" }).getAttribute("src"), /^blob:/, "Seen before it arrives")
      assert.ok(await sendButton.isDisabled())
      await eventually(() => sendButton.isEnabled())
      assert.equal(asked.put.length, 2)
      assert.equal(new Set(asked.put).size, 1, "The same key, so it isn't stored twice")
      await eventually(atEnd)
      await sendButton.tap()
      const first = page.getByRole("button", { name: "Abrir foto", exact: true })
      await first.waitFor()
      await eventually(async () => await chosen.count() === 0)
      const [ sent ] = (await last()).attachments
      assert.deepEqual([ sent.kind, sent.name, sent.bytes ], [ "photo", "IMG_1.jpeg", wide.length ])
      const original = Buffer.from(await (await owner(`attachments/${sent.id}/original`)).arrayBuffer())
      assert.ok(original.equals(wide), "The original, byte by byte")
      await eventually(atEnd)

      // Opens over the conversation, and every way out only closes it.
      const viewer = page.getByRole("dialog")
      const address = page.url()
      const ways = [ () => page.getByRole("button", { name: "Fechar" }).tap(), () => page.keyboard.press("Escape"), () => page.goBack() ]
      for (const leave of ways) {
        await first.tap()
        await viewer.waitFor()
        await leave()
        await viewer.waitFor({ state: "detached" })
        await page.waitForTimeout(200)
        assert.equal(page.url(), address)
        await field.waitFor()
        if (leave === ways[0]) assert.equal(await page.locator(".talk:focus-visible").count(), 0)
      }

      // The original goes to the share sheet, also when it takes longer than a tap lasts.
      await first.tap()
      await shot(page, "viewer")
      await page.evaluate(() => { window.tooLate = true })
      await page.getByRole("button", { name: /^Salvar original/ }).tap()
      await page.getByRole("button", { name: "Pronto. Toque para salvar" }).tap()
      await eventually(() => page.evaluate(() => window.shared.length === 1))
      assert.deepEqual(await page.evaluate(() => window.shared[0]), [ { name: "IMG_1.jpeg", type: "image/jpeg", size: wide.length } ])
      await page.getByRole("button", { name: "Fechar" }).tap()

      // Three from the assistant, to be saved together.
      const photos = [ jpeg("a.jpg", tall), jpeg("b.jpg", wide), jpeg("c.jpg", square) ]
      await fromAssistant("Prontas para o Instagram.", photos)
      const save = page.getByRole("button", { name: "Salvar 3 fotos" })
      await save.waitFor()
      await eventually(atEnd)
      await fits(page)
      await shot(page, "three")
      await save.tap()
      await eventually(() => page.evaluate(() => window.shared.at(-1).length === 3))
      await page.getByRole("button", { name: "Abrir foto 2 de 3" }).tap()
      await viewer.getByText("2 de 3").waitFor()
      await viewer.getByRole("button", { name: "Próxima foto" }).tap()
      await viewer.getByText("3 de 3").waitFor()
      await page.keyboard.press("ArrowLeft")
      await viewer.getByText("2 de 3").waitFor()
      await page.goBack()
      await viewer.waitFor({ state: "detached" })

      // After 30 days.
      await fromAssistant("Antigas", [ jpeg("antiga.jpg", tall), pdf("contrato.pdf") ], { old: true })
      await page.getByText("contrato.pdf").waitFor()
      assert.equal(await page.getByRole("link", { name: /contrato/ }).count(), 0)
      await first.last().tap()
      await viewer.getByText("O original foi apagado depois de 30 dias.").waitFor()
      assert.equal(await viewer.getByRole("button", { name: /Salvar/ }).count(), 0)
      await page.getByRole("button", { name: "Fechar" }).tap()

      // Other files.
      const long = "Relatório comprido da reunião de planejamento do segundo semestre, versão final revisada.pdf"
      await fromAssistant("Um de cada", [ pdf(long), { name: "IMG_2.mp4", buffer: movie }, { name: "nota.mp3", buffer: Buffer.from("ID3\x03\0\0\0\0\0\0") } ])
      await page.getByText("nota.mp3").waitFor()
      assert.deepEqual(await page.locator("video, audio").evaluateAll((players) => players.map(({ preload, controls }) => [ preload, controls ])), [ [ "none", true ], [ "none", true ] ])
      await eventually(atEnd)
      await fits(page)
      await shot(page, "files")
      await page.getByRole("link", { name: /Relatório/ }).tap()
      await eventually(() => page.evaluate((long) => window.shared.at(-1)[0].name === long, long))
      assert.equal(page.url(), address)

      // The form at its tallest, with the keyboard of an iPhone open.
      const many = Array.from({ length: 8 }, (_, i) => jpeg(`IMG_1${i}.jpeg`, [ wide, tall, square ][i % 3]))
      await page.route(FILES, async (route) => { await new Promise((resolve) => setTimeout(resolve, 400)); await route.continue() })
      await picker.setInputFiles([ ...many, pdf(long), jpeg("IMG_20.jpeg", wide), jpeg("IMG_21.jpeg", wide) ])
      await page.getByText("Cabem 10 arquivos em cada mensagem, e 1 ficou de fora.").waitFor()
      assert.equal(await chosen.count(), 10)
      await field.fill(Array.from({ length: 12 }, (_, i) => `linha ${i}`).join("\n"))
      await page.evaluate(() => { window.keyboardAt = 450; visualViewport.dispatchEvent(new Event("resize")) })
      await eventually(async () => { const { y, height } = await field.boundingBox(); return y + height <= 450 })
      await eventually(atEnd)
      await fits(page)
      const title = await page.locator(".conversation header").boundingBox()
      assert.ok((await chosen.first().boundingBox()).y > title.y + title.height)
      await shot(page, "tallest")
      // They go on while he looks at something else.
      await page.getByRole("link", { name: "Conversas" }).first().tap()
      await page.getByRole("link", { name: /Notas/ }).tap()
      await eventually(async () => await chosen.count() === 10)
      await page.evaluate(() => visualViewport.dispatchEvent(new Event("resize")))
      await eventually(() => sendButton.isEnabled(), 20000)
      await page.unroute(FILES)
      await shot(page, "tallest-ready")

      // The commands still open right above the field.
      await call("PUT", "commands", { commands: [ { name: "status", kind: "command", description: "Mostra a sessão", hint: "", aliases: [] } ] })
      await eventually(async () => { await field.fill(""); await field.pressSequentially("/st"); return await page.getByRole("option").count() === 1 })
      const [ commands, input ] = await Promise.all([ page.getByRole("listbox"), field ].map((part) => part.boundingBox()))
      assert.ok(commands.y > title.y + title.height && commands.y + commands.height <= input.y && input.y - commands.y - commands.height < 30, JSON.stringify([ title, commands, input ]))
      await shot(page, "commands")
      await field.fill("Do passeio")
      await page.evaluate(() => { window.keyboardAt = undefined; visualViewport.dispatchEvent(new Event("resize")) })

      // Removing, and keeping the order of the others.
      while (await chosen.count() > 2) await chosen.last().getByRole("button").tap()
      assert.equal(asked.deleted.length, 8)

      // After a failed send everything is still there, and nothing goes twice.
      const before = (await messages()).length
      // It arrives, and only the answer is lost.
      await page.route(MESSAGES, async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
      await sendButton.tap()
      await page.getByText("Não foi enviada.").waitFor()
      assert.equal(await field.inputValue(), "Do passeio")
      assert.equal(await chosen.count(), 2)
      // Also after closing the app.
      await page.reload()
      await field.waitFor()
      await eventually(async () => await chosen.count() === 2 && await sendButton.isEnabled())
      await shot(page, "kept")
      await sendButton.tap()
      await eventually(async () => await chosen.count() === 0 && await field.inputValue() === "")
      const [ failed, again ] = asked.sent.slice(-2)
      assert.deepEqual(again, failed)
      assert.equal((await messages()).length, before + 1)
      assert.deepEqual((await last()).attachments.map(({ name }) => name), [ "IMG_10.jpeg", "IMG_11.jpeg" ])
      await eventually(atEnd)

      // When it keeps failing he decides, and one that didn't arrive is lost with the app.
      await fail(FILES, 4)
      await picker.setInputFiles([ jpeg("IMG_30.jpeg", square) ])
      await page.getByText("IMG_30.jpeg não foi: não chegou ao Lifeboard.").waitFor({ timeout: 20000 })
      assert.ok(await sendButton.isDisabled())
      await shot(page, "failed")
      await page.reload()
      await page.getByText("Não chegaram ao Lifeboard antes de ele fechar: IMG_30.jpeg.").waitFor()
      assert.equal(await chosen.count(), 0)
      await fail(FILES, 4)
      await picker.setInputFiles([ jpeg("IMG_31.jpeg", square) ])
      await page.getByRole("button", { name: "Tentar de novo" }).tap({ timeout: 20000 })
      await eventually(() => sendButton.isEnabled())

      // Deleted by the server after a day.
      assert.equal((await owner(`attachments/${asked.put.at(-1)}`, { method: "DELETE" })).status, 204)
      await sendButton.tap()
      await page.getByText("um arquivo já tinha sido apagado").waitFor()
      await eventually(() => sendButton.isEnabled())
      await sendButton.tap()
      await eventually(async () => await chosen.count() === 0)

      // The list and the search say what there is.
      await page.getByRole("link", { name: "Conversas" }).first().tap()
      await page.getByText("Você: Foto").waitFor()
      await page.goto(`${URL}/busca`)
      await page.getByRole("searchbox").fill("relatorio comprido")
      await page.locator(".results a").tap()
      const found = page.locator(".revealed", { hasText: "Relatório" })
      await found.waitFor()
      await page.waitForTimeout(400)
      assert.ok(await found.evaluate((message) => { const { top } = message.getBoundingClientRect(); return top > 0 && top < innerHeight / 2 }), "It stays where the search opened it")

      // On a computer they can also be pasted and dropped, and saving is a download.
      const desk = await open(COMPUTER)
      const give = (kind, name) => desk.evaluate(([ kind, name ]) => {
        const data = new DataTransfer()
        data.items.add(new File([ "abc" ], name, { type: "text/plain" }))
        const event = new Event(kind, { bubbles: true, cancelable: true })
        Object.defineProperty(event, kind === "paste" ? "clipboardData" : "dataTransfer", { value: data })
        document.querySelector(kind === "paste" ? "textarea" : "nav").dispatchEvent(event)
        return event.defaultPrevented
      }, [ kind, name ])
      assert.ok(await give("paste", "colado.txt"))
      assert.ok(await give("drop", "solto.txt"))
      await desk.getByText("colado.txt").waitFor()
      await desk.getByText("solto.txt").waitFor()
      const downloads = []
      desk.on("download", (download) => downloads.push(download.suggestedFilename()))
      await desk.getByRole("button", { name: "Salvar 3 fotos" }).click()
      await eventually(() => downloads.length === 3)
      assert.deepEqual(downloads.sort(), [ "a.jpg", "b.jpg", "c.jpg" ])
      await shot(desk, "computer")

      // Without a connection the photos are here, and he can write, but not add files.
      const ours = (await messages()).flatMap(({ attachments }) => attachments.flatMap(({ digest }) => digest ?? []))
      assert.ok(ours.length > 6)
      await eventually(() => desk.evaluate(async (ours) => {
        const kept = await (await caches.open("lifeboard-images")).keys()
        return ours.every((digest) => kept.some(({ url }) => url.includes(digest)))
      }, ours), 30000)
      await page.close()
      await stop()
      await desk.reload()
      await desk.getByText("Fotos, arquivos e áudios só com conexão.").waitFor({ timeout: 30000 })
      assert.ok(await desk.getByRole("button", { name: "Adicionar fotos ou arquivos" }).isDisabled())
      await eventually(() => desk.getByRole("button", { name: "Abrir foto", exact: true }).last().locator("img").evaluate((image) => image.complete && image.naturalWidth > 0))
      await shot(desk, "offline")
      assert.deepEqual(errors.flat(), [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
