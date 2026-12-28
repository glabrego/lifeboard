// Voices in a conversation. Chromium records a made-up microphone for real. The WebKit
// of the tests has none, so it hears a tone, and the recording is a file made before.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, OWNER, serve, stop, URL } from "./support.js"

const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})

async function call(method, path, body, more = {}) {
  const headers = { Authorization: `Bearer ${readFileSync(join(dir, "access"), "utf8")}`, ...(Buffer.isBuffer(body) ? {} : { "Content-Type": "application/json" }), ...more }
  const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
  return response.status === 204 ? null : response.json()
}
const write = async (text) => (await call("POST", "messages", { channel: "notas", text })).id

const owner = (path, more = {}) => fetch(`${URL}/api/v1/${path}`, { ...more, headers: { ...OWNER, "X-Lifeboard": "1", ...more.headers } })
const messages = async () => (await (await owner("changes")).json()).collections.messages.saved.sort((a, b) => a.id - b.id)
const last = async () => (await messages()).at(-1)

// Takes what is waiting, as the assistant does, and returns what he asked to hear.
async function speeches() {
  const news = await call("GET", "inbox")
  await call("PUT", "inbox", { messages: news.messages.map(({ id }) => id), answers: [], stops: news.stops, speeches: news.speeches.map(({ id }) => id) })
  return news.speeches
}

// Seconds of a tone.
function tone(seconds, rate = 8000) {
  const samples = Buffer.from(Array.from({ length: seconds * rate }, (_, i) => 128 + 60 * Math.sin(i / 6)))
  const header = Buffer.alloc(44)
  header.write("RIFF"); header.writeUInt32LE(36 + samples.length, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate, 28)
  header.writeUInt16LE(1, 32); header.writeUInt16LE(8, 34); header.write("data", 36); header.writeUInt32LE(samples.length, 40)
  return Buffer.concat([ header, samples ])
}
const WAVE = Array.from({ length: 64 }, (_, i) => i % 16 > 12 ? "0" : Math.round(8 + 7 * Math.sin(i / 2.2)).toString(16)).join("")

async function speak(id, seconds, wave = WAVE) {
  const key = randomUUID()
  await call("PUT", `attachments/${key}`, tone(seconds), { "X-Voice-Seconds": String(seconds), "X-File-Name": "fala.wav", ...(wave ? { "X-Voice-Wave": wave } : {}) })
  await call("PUT", `messages/${id}/speech`, { attachment: key })
}

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

const SAMPLE = readFileSync("test/browser/voice.m4a").toString("base64")
const FAKE = { args: [ "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream" ] }

// Remembers what was opened, to see it released, and can refuse.
function prepare({ sample, fake }) {
  window.streams = []
  window.refusal = null
  window.blocked = []
  document.addEventListener("securitypolicyviolation", ({ blockedURI }) => window.blocked.push(blockedURI))
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  const tone = () => {
    const context = new AudioContext(), sound = context.createOscillator(), volume = context.createGain(), beat = context.createOscillator(), out = context.createMediaStreamDestination()
    beat.frequency.value = 1.5
    beat.connect(volume.gain)
    sound.connect(volume).connect(out)
    sound.start()
    beat.start()
    return out.stream
  }
  navigator.mediaDevices.getUserMedia = async (wanted) => {
    if (window.refusal) throw new DOMException("", window.refusal)
    const stream = fake ? tone() : await real(wanted)
    window.streams.push(stream)
    return stream
  }
  if (!fake) return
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
  test(`records and plays voices in ${type.name()}`, { timeout: 300000 }, async () => {
    await serve()
    await run("chat:channel[notas,Notas]")
    await run(`chat:access[${join(dir, "access")}]`)
    await call("GET", "inbox")
    const browser = await type.launch(type === chromium ? FAKE : {})
    const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
    const open = async (more = {}) => {
      const context = await browser.newContext({ ...PHONE, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", ...more })
      if (type === chromium) await context.grantPermissions([ "microphone" ], { origin: URL })
      await context.addInitScript(prepare, { sample: SAMPLE, fake: type === webkit })
      return context.newPage()
    }
    try {
      // Requests that go through a service worker can't be stopped by a test.
      const page = await open({ serviceWorkers: "block" })
      const errors = errorsIn(page)
      const asked = { put: [], sent: [], deleted: [] }
      page.on("request", (request) => {
        const key = request.url().match(/attachments\/([0-9a-f-]{36})$/)?.[1]
        if (key) asked[request.method() === "PUT" ? "put" : "deleted"].push(key)
        else if (/channels\/\d+\/messages$/.test(request.url())) asked.sent.push(request.postDataJSON())
      })
      const FILES = "**/api/v1/attachments/*", MESSAGES = "**/api/v1/channels/*/messages"
      const button = (name) => page.getByRole("button", { name, exact: true })
      const field = page.getByLabel("Mensagem para Notas")
      const text = (value) => page.getByText(value, { exact: true })
      const bubble = page.locator(".bubble").last()
      const bar = page.locator(".recording")
      const talk = page.getByRole("log")
      const atEnd = () => talk.evaluate((list) => list.scrollHeight - list.scrollTop - list.clientHeight < 2)
      const released = () => page.evaluate(() => window.streams.every((stream) => stream.getTracks().every(({ readyState }) => readyState === "ended")))
      const playing = () => page.evaluate(() => [ ...document.querySelectorAll("audio, video") ].filter(({ paused }) => !paused).length)
      const fits = async () => assert.deepEqual(await page.evaluate(() => [ document.documentElement.scrollWidth > innerWidth ? "page" : [], ...document.querySelectorAll("main *") ].flat()
        .filter((part) => part === "page" || (!part.closest(".visually-hidden, .wave") && part.getBoundingClientRect().right > innerWidth - 15 && !part.matches(".conversation, main"))).map((part) => part.outerHTML?.slice(0, 90) ?? part)), [])
      const shot = async (name) => {
        for (const width of [ 390, 320 ]) {
          await page.setViewportSize({ width, height: width === 390 ? 844 : 640 })
          await page.waitForTimeout(150)
          await fits()
          if (!shots) continue
          for (const colorScheme of [ "light", "dark" ]) {
            await page.emulateMedia({ colorScheme })
            await page.waitForTimeout(100)
            await page.screenshot({ path: join(shots, `${type.name()}-${name}-${width}-${colorScheme}.png`) })
          }
        }
        await page.emulateMedia({ colorScheme: "light" })
        await page.setViewportSize(PHONE.viewport)
      }
      const record = async (time = 1500) => {
        await button("Gravar áudio").tap()
        await bar.waitFor()
        await page.waitForTimeout(time)
      }
      // As the system does with a page that goes to the background.
      const hide = (hidden) => page.evaluate((hidden) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
        document.dispatchEvent(new Event("visibilitychange"))
      }, hidden)

      for (let i = 0; i < 9; i += 1) await write(`Linha ${i}\n\noutra`)
      const pages = await write("Faltam **84 páginas**. No seu ritmo, dá para terminar no sábado.")
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Notas/ }).tap()
      await text("84 páginas").waitFor()
      await shot("01-empty")

      // The arrow takes the place of the microphone as soon as he writes.
      await field.fill("Oi")
      assert.equal(await button("Gravar áudio").count(), 0)
      await button("Enviar").waitFor()
      await field.fill("")

      // The wave moves with the sound, and nothing stays open or goes anywhere.
      await record(2200)
      assert.match(await bar.locator("time").innerText(), /^0:0[23]$/)
      assert.ok(await field.isHidden())
      const drawn = () => bar.locator("path").getAttribute("d")
      const before = await drawn()
      await eventually(async () => await drawn() !== before, 1000)
      await shot("02-recording")
      await button("Descartar").tap()
      await field.waitFor()
      assert.ok(await released())
      assert.deepEqual(asked.put, [])

      await record(100)
      await button("Enviar").tap()
      await page.getByText("Ficou muito curto").waitFor()
      assert.ok(await released())

      // Sent by itself, with what only this device knows.
      await record(3300)
      await button("Enviar").tap()
      await text("Transcrevendo…").waitFor()
      assert.ok(await released())
      const sent = await last()
      const [ voice ] = sent.attachments
      assert.deepEqual([ sent.text, sent.attachments.length, voice.kind, voice.transcript ], [ "", 1, "voice", null ])
      assert.ok(voice.seconds >= 3 && voice.seconds <= 5, `${voice.seconds}`)
      assert.match(voice.type, /^audio\/(mp4|webm)$/)
      assert.match(voice.wave, /^[0-9a-f]{64}$/)
      assert.ok(new Set(voice.wave).size > 3 && voice.wave.includes("f"), voice.wave)
      assert.equal(await bubble.locator(".file").count(), 0)
      await eventually(atEnd)
      await shot("03-transcribing")

      // His words, as they are.
      await call("PUT", `attachments/${voice.id}/transcript`, { text: "Li mais **vinte** páginas agora à tarde, na rede da varanda." })
      await text("Li mais **vinte** páginas agora à tarde, na rede da varanda.").waitFor()
      await eventually(atEnd)
      await shot("04-transcript")

      // What was recorded for real plays here.
      const sound = bubble.locator("audio")
      assert.deepEqual(await sound.evaluate(({ preload, paused }) => [ preload, paused ]), [ "none", true ])
      await bubble.getByRole("button", { name: "Tocar áudio" }).tap()
      await eventually(() => sound.evaluate(({ currentTime }) => currentTime > 0.5))
      await bubble.getByRole("button", { name: "Pausar áudio" }).tap()

      await record(1300)
      await button("Enviar").tap()
      await text("Transcrevendo…").waitFor()
      await call("PUT", `attachments/${(await last()).attachments[0].id}/transcript`, { text: "" })
      await text("Não deu para entender o áudio.").waitFor()
      await shot("05-not-understood")

      // Refused.
      await page.evaluate(() => { window.refusal = "NotAllowedError" })
      await button("Gravar áudio").tap()
      await page.getByText("Ajustes, Apps, Safari, Microfone").waitFor()
      await shot("06-refused")
      await page.evaluate(() => { window.refusal = null })

      // It fails in both steps, and he has only one message in the end.
      const count = (await messages()).length
      asked.put.length = asked.sent.length = 0
      await page.route(FILES, (route) => route.abort(), { times: 4 })
      await record()
      await button("Enviar").tap()
      await text("O áudio não foi enviado: não chegou ao Lifeboard.").waitFor({ timeout: 20000 })
      await bar.waitFor()
      assert.ok(await button("Descartar").isEnabled())
      await shot("07-not-sent")
      // It arrives, and only the answer is lost.
      await page.route(MESSAGES, async (route) => { await route.fetch(); await route.abort() }, { times: 1 })
      await button("Tentar de novo").tap()
      await page.getByText("O áudio não foi enviado. Ele fica aqui").waitFor()
      await button("Tentar de novo").tap()
      await field.waitFor()
      assert.equal((await messages()).length, count + 1)
      assert.equal(new Set(asked.put).size, 1)
      assert.deepEqual(asked.sent[1], asked.sent[0])

      // A call, the background and another screen stop it, and nothing is lost or sent.
      const interruptions = [
        [ "A gravação foi interrompida.", () => page.evaluate(() => window.streams.at(-1).getTracks()[0].dispatchEvent(new Event("mute"))) ],
        [ "A gravação foi interrompida.", async () => { await hide(true); await hide(false) } ],
        [ "A gravação parou quando você saiu da conversa.", async () => { await page.getByRole("link", { name: "Conversas" }).first().tap(); await page.getByRole("link", { name: /Notas/ }).tap() } ]
      ]
      for (const [ words, interrupt ] of interruptions) {
        await record()
        await interrupt()
        await page.getByText(words).waitFor()
        assert.ok(await released())
        assert.match(await bar.locator("time").innerText(), /^0:0[12]$/)
        assert.equal((await messages()).length, count + 1)
        if (interrupt === interruptions[0][1]) await shot("08-interrupted")
        if (interrupt !== interruptions[2][1]) await button("Descartar").tap()
      }
      // A computer asks before losing it.
      assert.ok(await page.evaluate(() => { const event = new Event("beforeunload", { cancelable: true }); dispatchEvent(event); return event.defaultPrevented }))
      await button("Enviar").tap()
      await field.waitFor()
      assert.equal((await messages()).length, count + 2)

      // He can record while the assistant works, and also stop it.
      await call("PATCH", "channels/notas", { working: true })
      await button("Parar").waitFor()
      assert.ok(await button("Gravar áudio").isEnabled())
      await shot("09-working")
      await call("PATCH", "channels/notas", { working: false })
      await button("Parar").waitFor({ state: "detached" })

      // Asks to hear an answer. The button is as high as a finger, and nothing moves.
      await speeches()
      const answer = await write("Anotei: **20 páginas**, à tarde, na varanda. Faltam 64, e no sábado você termina com folga.")
      const listen = bubble.getByRole("button", { name: "Ouvir", exact: true })
      await listen.waitFor()
      await eventually(atEnd)
      const [ top, bottom ] = await listen.evaluate((element) => {
        const { left, top, height } = element.getBoundingClientRect()
        const hits = Array.from({ length: 90 }, (_, i) => top + height / 2 - 45 + i).filter((y) => document.elementFromPoint(left + 10, y) === element)
        return [ hits[0], hits.at(-1) ]
      })
      assert.ok(bottom - top >= 43, `${bottom - top}`)
      const height = async () => (await bubble.boundingBox()).height
      const tall = await height()
      await shot("10-listen")
      await listen.tap()
      await bubble.getByText("Preparando o áudio…").waitFor()
      assert.equal(await height(), tall)
      assert.deepEqual((await speeches()).map(({ id }) => id), [ answer ])
      await shot("11-preparing")
      await speak(answer, 6)
      const play = bubble.getByRole("button", { name: "Tocar áudio" })
      const slider = bubble.getByRole("slider", { name: "Posição no áudio" })
      await play.waitFor()
      await eventually(atEnd)
      await page.waitForTimeout(300)
      assert.equal(await playing(), 0, "It waits for a tap")
      assert.equal(await listen.count(), 0)
      const seen = () => slider.getAttribute("aria-valuetext")
      assert.equal(await seen(), "0:00 de 0:06")
      await shot("12-player-start")

      // Only one at a time.
      const first = page.getByRole("button", { name: "Tocar áudio" }).first()
      await first.tap()
      await eventually(async () => await playing() === 1)
      await play.tap()
      await bubble.getByRole("button", { name: "Pausar áudio" }).waitFor()
      await eventually(async () => await playing() === 1)
      assert.equal(await page.getByRole("button", { name: "Pausar áudio" }).count(), 1)

      const now = () => sound.evaluate(({ currentTime }) => currentTime)
      // It moves smoothly, and nothing else of the conversation is drawn again.
      await eventually(async () => await now() > 0.1)
      const { steps, elsewhere } = await page.evaluate(async () => {
        const voice = [ ...document.querySelectorAll(".voice") ].at(-1), steps = new Set()
        let elsewhere = 0
        const watch = new MutationObserver((changes) => {
          for (const { target } of changes) if (!voice.contains(target)) elsewhere += 1
          steps.add(voice.querySelector(".position").style.getPropertyValue("--part"))
        })
        watch.observe(document.querySelector(".talk"), { subtree: true, childList: true, attributes: true, characterData: true })
        await new Promise((resolve) => setTimeout(resolve, 1000))
        watch.disconnect()
        return { steps: steps.size, elsewhere }
      })
      // The audio itself only tells about four times in a second.
      assert.ok(steps > 6, `${steps}`)
      assert.equal(elsewhere, 0)

      // A tap in the middle, a drag to the end of it, and the keyboard.
      const wave = await bubble.locator(".position").boundingBox()
      const at = (part) => [ wave.x + wave.width * part, wave.y + wave.height / 2 ]
      await page.touchscreen.tap(...at(0.5))
      await eventually(async () => { const middle = await now(); return middle > 2.6 && middle < 4 }, 1000)
      await bubble.getByRole("button", { name: "Pausar áudio" }).tap()
      await shot("13-player-middle")
      await page.mouse.move(...at(0.2))
      await page.mouse.down()
      await page.mouse.move(...at(0.6), { steps: 4 })
      await page.mouse.move(...at(0.8), { steps: 4 })
      await page.mouse.up()
      assert.ok(Math.abs(await now() - 4.8) < 0.2, `${await now()}`)
      await slider.focus()
      await page.keyboard.press("ArrowLeft")
      assert.equal(await seen(), "0:04 de 0:06")
      await page.keyboard.press("End")
      assert.equal(await seen(), "0:06 de 0:06")
      await shot("14-player-end")
      await page.keyboard.press("ArrowLeft")
      await play.tap()
      // At the end it goes back to the beginning.
      await eventually(async () => await seen() === "0:00 de 0:06" && await playing() === 0, 5000)

      // Without a wave there is a plain bar, and it also starts from where he taps.
      const plain = await write("Sem o desenho da onda.")
      await bubble.getByRole("button", { name: "Ouvir", exact: true }).tap()
      await eventually(async () => (await speeches()).length === 1)
      await speak(plain, 4, null)
      await bubble.locator(".plain-bar").waitFor()
      const line = await bubble.locator(".position").boundingBox()
      await page.touchscreen.tap(line.x + line.width / 2, line.y + line.height / 2)
      await play.tap()
      await eventually(async () => await now() > 2)
      await shot("15-player-plain")

      // A failure is said, and another try asks again.
      await talk.evaluate((list) => { list.scrollTop = list.scrollHeight })
      await page.waitForTimeout(200)
      await write("Esta falha.")
      await bubble.getByRole("button", { name: "Ouvir", exact: true }).tap()
      let failing
      await eventually(async () => { [ failing ] = await speeches(); return failing })
      await call("PUT", `messages/${failing.id}/speech`, { failed: true })
      await bubble.getByText("Não deu para gerar o áudio.").waitFor()
      await eventually(atEnd)
      await shot("16-failed")
      await bubble.getByRole("button", { name: "Tentar de novo" }).tap()
      await bubble.getByText("Preparando o áudio…").waitFor()
      assert.deepEqual((await speeches()).map(({ id }) => id), [ failing.id ])
      await call("PUT", `messages/${failing.id}/speech`, { failed: true })

      // The server has the last word.
      await write("Recusada.")
      await page.route("**/speech", (route) => route.fulfill({ status: 422, json: { error: "invalid" } }), { times: 1 })
      await bubble.getByRole("button", { name: "Ouvir", exact: true }).tap()
      await bubble.getByText("Esta mensagem não pode virar áudio.").waitFor()

      // One that doesn't load says so, and works on the next tap.
      await write("Não carrega.")
      const silent = await last()
      await bubble.getByRole("button", { name: "Ouvir", exact: true }).tap()
      await eventually(async () => (await speeches()).length === 1)
      await speak(silent.id, 2)
      const originals = join(dir, "data/files/originals")
      renameSync(originals, `${originals}-away`)
      await play.tap()
      await bubble.getByText("Não deu para tocar o áudio.").waitFor()
      await shot("19-not-played")
      renameSync(`${originals}-away`, originals)
      await play.tap()
      await eventually(async () => await now() > 0.3)

      // He is reading above, and what arrives doesn't move him.
      await talk.evaluate((list) => { list.scrollTop = 0 })
      await page.waitForTimeout(200)
      await write("Chegou depois.")
      await text("Chegou depois.").waitFor()
      assert.equal(await talk.evaluate(({ scrollTop }) => scrollTop), 0)

      // After 30 days the words stay, and an answer can be asked for again. The new voice
      // starts from its beginning, wherever he was in the old one.
      await page.locator(`#message-${answer}`).getByRole("slider").focus()
      await page.keyboard.press("End")
      await run("runner", `Message.find(${answer}).attachments.each(&:delete_original); Attachment.find(${voice.id}).delete_original`)
      const old = page.locator(`#message-${answer}`)
      await old.getByText("O áudio foi apagado depois de 30 dias.").waitFor({ timeout: 20000 })
      await old.getByRole("button", { name: "Ouvir", exact: true }).waitFor()
      const his = page.locator(`#message-${sent.id}`)
      await his.getByText("O áudio foi apagado depois de 30 dias.").waitFor()
      await his.getByText("na rede da varanda").waitFor()
      assert.equal(await his.locator("audio").count(), 0)
      await his.evaluate((element) => element.scrollIntoView({ block: "center" }))
      await shot("17-deleted")
      await old.evaluate((element) => element.scrollIntoView({ block: "center" }))
      await shot("18-deleted-answer")
      await old.getByRole("button", { name: "Ouvir", exact: true }).tap()
      await eventually(async () => (await speeches()).length === 1)
      await speak(answer, 3)
      await old.getByRole("slider").waitFor()
      assert.equal(await old.getByRole("slider").getAttribute("aria-valuetext"), "0:00 de 0:03")
      assert.equal(await old.getByText("apagado").count(), 0)
      assert.equal(await page.locator(`#message-${pages}`).getByRole("button", { name: "Ouvir", exact: true }).count(), 1)

      // The list and the search know it by what he said.
      await page.goto(`${URL}/busca`)
      await page.getByRole("searchbox").fill("rede varanda")
      await page.locator(".results a", { hasText: "Li mais **vinte** páginas" }).waitFor()
      assert.deepEqual(await page.evaluate(() => window.blocked), [])
      assert.deepEqual(errors, [])
      await page.context().close()

      // A new version waits while there is a recording, and with less motion the wave
      // is still, but measured.
      const other = await open({ reducedMotion: "reduce" })
      await other.goto(`${URL}/conversas`)
      await eventually(() => other.evaluate(() => navigator.serviceWorker.controller !== null))
      await other.reload()
      await other.getByRole("link", { name: /Notas/ }).tap()
      await other.getByRole("button", { name: "Gravar áudio" }).tap()
      await other.waitForTimeout(2500)
      const still = await other.locator(".recording path").getAttribute("d")
      assert.equal(new Set(still.match(/v[\d.]+/g)).size, 1)
      await other.evaluate(() => {
        window.same = true
        navigator.serviceWorker.dispatchEvent(new Event("controllerchange"))
        for (const hidden of [ true, false ]) {
          Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
          document.dispatchEvent(new Event("visibilitychange"))
        }
      })
      await other.getByText("A gravação foi interrompida.").waitFor()
      await other.waitForTimeout(500)
      assert.ok(await other.evaluate(() => window.same))
      await other.getByRole("button", { name: "Enviar" }).tap()
      await other.getByLabel("Mensagem para Notas").waitFor()
      assert.ok(new Set((await last()).attachments[0].wave).size > 3)

      // Without a connection there is no recording, and it says why.
      await stop()
      await other.getByText("Fotos, arquivos e áudios só com conexão.").waitFor({ timeout: 30000 })
      assert.ok(await other.getByRole("button", { name: "Gravar áudio" }).isDisabled())
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
