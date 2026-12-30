// How the screens take the place they have, from a phone to a computer. The numbers
// are what he sees: what is beside what, what fits, and what stays where it was.
import { before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, iso, isoYesterday, OWNER, serve, URL, writeDaily } from "./support.js"

const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})

const daysAgo = (days) => {
  const date = new Date(`${iso}T12:00`)
  date.setDate(date.getDate() - days)
  return [ date.getFullYear(), date.getMonth() + 1, date.getDate() ].map((part) => String(part).padStart(2, "0")).join("-")
}

before(async () => {
  const today = readFileSync("test/fixtures/vault/Journal/2030/01/2030-01-10.md", "utf8")
  writeDaily(iso, today.replace("\n## Diário", "- 20:00 — Li até 60% do [[Um Livro]] #log/leitura\n\n## Diário"))
  writeDaily(isoYesterday, "## Log\n\n- 07:00 — Ontem foi assim #log/casa\n")
  // One for each bar and point of the charts.
  for (let week = 1; week < 13; week += 1) {
    writeDaily(daysAgo(week * 7), `## Log\n\n- 08:00 — [Pedalei](https://www.strava.com/activities/${week}) ${10 + week * 7 % 40},5 km em ${40 + week} min #log/esporte\n- 09:00 — Completei o tanque do [[Carro]] com 40 L de gasolina, com 100.${100 + (13 - week) * 40} km no painel, R$ 240,00 (R$ 6,00/L); 440 km desde o último tanque cheio, ~${10 + week % 3},0 km/L #log/carro\n`)
  }
  writeFileSync(join(dir, "vault/References/Horta.md"), [
    "---", "type: area", "---", "", `- [ ] Regar as [[Plantas|plantas]] #casa 🔼 📅 ${iso}`, `- [x] Podar ✅ ${iso}`, ""
  ].join("\n"))
  await serve()
  await run("runner", `
    say = ->(channel, author, text) { channel.messages.create!(author:, state: author == "owner" ? "delivered" : "done", text:, sent_at: Time.current) }
    main = Channel.add("geral", "Geral")
    say.(main, "assistant", "Tudo certo por aqui.")
    plants = Channel.add("horta", "Horta")
    20.times do |i|
      say.(plants, "owner", "Pergunta #{i}: quando eu rego as plantas da varanda?")
      say.(plants, "assistant", "Resposta #{i}: **de manhã cedo**, antes do sol. " + "As folhas não queimam, e a terra guarda a água por mais tempo. " * 3)
    end
    18.times { |i| say.(Channel.add("lista-#{i}", "Lista #{i}"), "assistant", "Um assunto inventado, com uma frase que não cabe na linha.") }
    calendar = Calendar.create!(external_id: "made-up", name: "Pessoal", kind: "details", followed: true, counts: true)
    calendar.events.create!(external_id: "one", series_id: "one", title: "Oficina de cerâmica", location: "Rua Dois, 2", starts_at: Time.current, ends_at: 1.hour.from_now)
  `)
})

const SIZES = [ [ 390, 844 ], [ 744, 1133 ], [ 820, 1180 ], [ 1180, 820 ], [ 844, 390 ] ]
const WIDE = 744
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

const open = async (browser, [ width, height ], more = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block", ...more })
  await context.addInitScript(() => {
    // What an iPhone does when the keyboard opens: only this gets smaller.
    const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, "height")
    Object.defineProperty(visualViewport, "height", { get: () => window.keyboardAt ?? real.get.call(visualViewport) })
    window.moves = 0
    const move = document.startViewTransition?.bind(document)
    if (move) document.startViewTransition = (change) => { window.moves += 1; return move(change) }
  })
  const page = await context.newPage()
  return { page, errors: errorsIn(page) }
}

const box = async (part) => {
  const { x, y, width, height } = await part.boundingBox()
  return { left: x, top: y, right: x + width, bottom: y + height, width, height }
}
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1.5, `${message}: ${a} and ${b}`)
const path = (page) => new globalThis.URL(page.url()).pathname

// Runs in the page: what goes out of the sides of the window.
const outside = () => [ document.documentElement.scrollWidth > innerWidth ? "page" : [], ...document.querySelectorAll("main *, nav *") ].flat()
  .filter((part) => part === "page" || (!part.closest(".visually-hidden") && (part.getBoundingClientRect().right > innerWidth + 0.5 || part.getBoundingClientRect().left < -0.5)))
  .map((part) => part.outerHTML?.slice(0, 90) ?? part)

for (const type of [ chromium, webkit ]) {
  test(`fits every screen in ${type.name()}`, { timeout: 300000 }, async () => {
    const browser = await type.launch()
    try {
      for (const size of SIZES) {
        const [ width, height ] = size
        const { page, errors } = await open(browser, size)
        const nav = page.getByRole("navigation", { name: "Principal" })
        await page.goto(`${URL}/cafes`)
        const coffee = await page.locator(".rows a").first().getAttribute("href")
        await page.goto(`${URL}/treinos`)
        const workout = await page.locator(".rows a").first().getAttribute("href")
        await page.goto(`${URL}/calendario`)
        const event = await page.locator(".events a").first().getAttribute("href")
        await page.goto(`${URL}/conversas`)
        const talk = await page.getByRole("link", { name: /Horta/ }).getAttribute("href")
        await page.goto(`${URL}/tarefas/projetos`)
        const project = await page.getByRole("link", { name: /Casa/ }).first().getAttribute("href")

        const screens = { inicio: "/", dia: `/dias/${isoYesterday}`, tarefas: "/tarefas", projetos: "/tarefas/projetos", projeto: project, calendario: "/calendario", compromisso: event, cafes: "/cafes", cafe: coffee, treinos: "/treinos", treino: workout, busca: "/busca", aparelho: "/aparelho", conversas: "/conversas", conversa: talk, nova: "/conversas/nova", apagada: "/conversas/99999", nada: "/nada" }
        for (const [ name, address ] of Object.entries(screens)) {
          const where = `${address} at ${width}x${height}`
          await page.goto(URL + address)
          await page.locator("main h1").last().waitFor()
          await page.evaluate(() => document.fonts.ready)
          assert.deepEqual(await page.evaluate(outside), [], where)

          // The bar is whole, whatever the height, and nothing is under it.
          const bar = await box(nav)
          assert.deepEqual((await nav.locator("a, button").allInnerTexts()).map((text) => text.trim()), [ "Início", "Tarefas", "Calendário", "Conversas", "Capturar" ], where)
          for (const item of await nav.locator("a, button").all()) {
            const { top, bottom, width, height } = await box(item)
            assert.ok(top >= bar.top && bottom <= bar.bottom && width >= 44 && height >= 44, `${where}: ${top} ${bottom} ${width}x${height}`)
          }
          if (width < WIDE) {
            assert.deepEqual([ bar.left, bar.right, bar.bottom ], [ 0, width, height ], where)
          } else {
            assert.deepEqual([ bar.left, bar.top, bar.bottom ], [ 0, 0, height ], where)
            assert.ok(bar.right < 100, where)
            assert.ok(await page.evaluate((right) => [ ...document.querySelectorAll("main h1, main p, main section, main a") ].every((part) => part.closest(".visually-hidden") || !part.offsetWidth || part.getBoundingClientRect().left >= right), bar.right), where)
          }
          // A line is never longer than what is comfortable to read.
          assert.ok(await page.evaluate(() => [ ...document.querySelectorAll("main p, main dd, main .log div") ].every((part) => part.offsetWidth <= 46 * 16)), where)

          if (!shots) continue
          await page.waitForTimeout(150)
          for (const colorScheme of [ "light", "dark" ]) {
            await page.emulateMedia({ colorScheme })
            await page.screenshot({ path: join(shots, `${type.name()}-${width}x${height}-${name}-${colorScheme}.png`) })
          }
          await page.emulateMedia({ colorScheme: "light" })
        }
        assert.deepEqual(errors, [])
        await page.context().close()
      }
    } finally {
      await browser.close()
    }
  })

  test(`goes around with the bar in ${type.name()}`, { timeout: 120000 }, async () => {
    const browser = await type.launch()
    try {
      for (const size of [ [ 390, 844 ], [ 1180, 820 ] ]) {
        const { page, errors } = await open(browser, size)
        const nav = page.getByRole("navigation", { name: "Principal" })
        const marked = () => nav.locator("[aria-current]").allInnerTexts().then((texts) => texts.map((text) => text.trim()))
        const heading = (name) => page.getByRole("heading", { name, exact: true, level: 1 })
        const settled = () => page.waitForTimeout(400)

        // Coffees and workouts are inside the home, and each screen has its way back.
        for (const [ link, title, list ] of [ [ "Ver todos os cafés", "Cafés", "/cafes" ], [ "Ver todos os treinos", "Treinos", "/treinos" ] ]) {
          await page.goto(URL)
          const { height } = await box(page.getByRole("link", { name: link }))
          assert.ok(height >= 40, `${height}`)
          await page.getByRole("link", { name: link }).click()
          await heading(title).waitFor()
          await settled()
          assert.equal(path(page), list)
          assert.deepEqual(await marked(), [ "Início" ])
          const inside = await page.locator(".rows a").first().getAttribute("href")

          await page.goto(URL + inside)
          const back = page.locator(".back")
          assert.match(await back.innerText(), new RegExp(title))
          await back.click()
          await heading(title).waitFor()
          await settled()
          assert.deepEqual(await marked(), [ "Início" ])
          assert.match(await back.innerText(), /Início/)
          await back.click()
          await page.locator(".open-tasks").waitFor()
          await settled()
        }

        // The button isn't a place: the screen stays where it is.
        const button = nav.getByRole("button", { name: "Capturar" })
        const bar = await box(nav), place = await box(button)
        if (size[0] < WIDE) assert.ok(place.right > size[0] - 40 && place.left > size[0] / 2, "at the right end")
        else assert.ok(place.top < (await box(nav.getByRole("link").first())).top && place.right <= bar.right, "at the top")
        await button.click()
        await page.getByRole("dialog", { name: "Capturar" }).waitFor()
        assert.equal(path(page), "/")
        assert.deepEqual(errors, [])
        await page.context().close()
      }
    } finally {
      await browser.close()
    }
  })

  test(`puts the charts beside the log in ${type.name()}`, { timeout: 60000 }, async () => {
    const browser = await type.launch()
    try {
      const { page } = await open(browser, [ 1180, 820 ])
      await page.goto(URL)
      const log = page.getByRole("region", { name: "Log do dia" })
      const charts = page.locator("section", { has: page.getByRole("heading", { name: /Movimento|Café|Carro|Leitura/ }) })
      await log.waitFor()
      await eventually(async () => await charts.count() === 4)
      const shot = async (width) => {
        if (!shots) return
        await charts.first().evaluate((element) => element.scrollIntoView())
        for (const colorScheme of [ "light", "dark" ]) {
          await page.emulateMedia({ colorScheme })
          await page.screenshot({ path: join(shots, `${type.name()}-${width}-graficos-${colorScheme}.png`) })
        }
        await page.evaluate(() => scrollTo(0, 0))
      }
      for (const [ width, height ] of [ [ 1180, 820 ], [ 1000, 750 ] ]) {
        await page.setViewportSize({ width, height })
        const day = await box(log)
        for (const chart of await charts.all()) assert.ok((await box(chart)).left > day.right)
        assert.ok((await box(charts.first())).top < (await box(page.locator("h1"))).bottom, "They start at the top")
        assert.ok(day.width > 400, `${day.width}`)
        // As large as on a phone, where they are drawn to be read.
        assert.ok((await box(page.locator(".bars"))).width > 320)
        await shot(width)
      }

      // Without room for both, first the log and then the charts.
      for (const [ width, height ] of [ [ 820, 1180 ], [ 390, 844 ] ]) {
        await page.setViewportSize({ width, height })
        const { bottom } = await box(log)
        for (const chart of await charts.all()) assert.ok((await box(chart)).top >= bottom - 1)
        await shot(width)
      }

      // A long time without workouts, and the old ones are still behind their link.
      await page.clock.setFixedTime(new Date("2032-06-01T12:00:00"))
      await page.goto(URL)
      await page.getByText("Nenhum treino no período.").waitFor()
      assert.equal(await page.getByRole("link", { name: "Ver todos os treinos" }).getAttribute("href"), "/treinos")
    } finally {
      await browser.close()
    }
  })

  test(`shows the list and the conversation side by side in ${type.name()}`, { timeout: 180000 }, async () => {
    const browser = await type.launch()
    try {
      for (const size of SIZES.filter(([ width ]) => width >= WIDE)) {
        const [ width, height ] = size
        const { page, errors } = await open(browser, size)
        const link = (name) => page.getByRole("main").getByRole("link", { name })
        const list = page.locator(".side")
        const talk = page.getByRole("log")
        const field = page.getByLabel("Mensagem para Horta")

        await page.goto(`${URL}/conversas`)
        await page.getByText("Escolha um canal ou uma conversa").waitFor()
        await link(/Horta/).click()
        await field.waitFor()
        const [ bar, side, messages, form ] = await Promise.all([ page.getByRole("navigation", { name: "Principal" }), list, talk, page.locator(".conversation form") ].map(box))
        near(side.left, bar.right, "The list is beside the bar")
        near(side.height, height, "The list goes from top to bottom")
        assert.ok(side.width >= 17 * 16 && side.width <= 22 * 16, `${side.width}`)
        assert.ok(messages.left >= side.right && messages.width > 300, `${messages.left} ${messages.width}`)
        assert.ok(form.bottom <= height && form.bottom > height - 30, `${form.bottom}`)
        assert.equal(await page.getByText("Escolha um canal ou uma conversa").count(), 0)
        assert.equal(await page.locator(".conversation .back").isVisible(), false)
        assert.ok(await talk.evaluate((part) => part.scrollHeight - part.scrollTop - part.clientHeight < 2), "It opens at the end")

        // Each one scrolls by itself.
        await page.mouse.move(side.left + 60, height / 2)
        await page.mouse.wheel(0, 260)
        await eventually(() => list.evaluate(({ scrollTop }) => scrollTop > 100), 3000)
        await page.waitForTimeout(400)
        assert.ok(await talk.evaluate((part) => part.scrollHeight - part.scrollTop - part.clientHeight < 2))
        assert.equal(await page.evaluate(() => scrollY), 0)

        // Another one changes only the right side.
        const place = await list.evaluate(({ scrollTop }) => scrollTop)
        await page.evaluate(() => { window.moves = 0; window.side = document.querySelector(".side") })
        const other = link(/Lista 9/)
        await other.focus()
        const from = await list.evaluate(({ scrollTop }) => scrollTop)
        await page.keyboard.press("Enter")
        await page.getByLabel("Mensagem para Lista 9").waitFor()
        assert.equal(await list.evaluate(({ scrollTop }) => scrollTop), from)
        assert.ok(from >= place)
        // From the keyboard he can go on to the next one.
        assert.ok(await other.evaluate((element) => element === document.activeElement))
        await page.goBack()
        await field.waitFor()
        assert.equal(await list.evaluate(({ scrollTop }) => scrollTop), from)
        assert.ok(await page.evaluate(() => window.side === document.querySelector(".side")))
        assert.equal(await page.evaluate(() => window.moves), 0)

        // A new one is written there too.
        await page.goto(`${URL}/conversas/nova`)
        const title = await box(page.getByRole("heading", { name: "Nova conversa" }))
        assert.ok(title.left >= (await box(list)).right)
        await link(/Horta/).waitFor()
        assert.deepEqual(errors, [])
        await page.context().close()
      }
    } finally {
      await browser.close()
    }
  })

  test(`keeps what he is doing when the tablet turns in ${type.name()}`, { timeout: 120000 }, async () => {
    const browser = await type.launch()
    try {
      const { page, errors } = await open(browser, [ 744, 1133 ])
      // A sound made up by the browser, because the one of WebKit has no microphone.
      await page.addInitScript(() => {
        // Kept, or WebKit may give another one later, without the change.
        window.devices = navigator.mediaDevices
        window.devices.getUserMedia = async () => {
          const context = new AudioContext(), sound = context.createOscillator(), out = context.createMediaStreamDestination()
          sound.connect(out)
          sound.start()
          return out.stream
        }
        window.MediaRecorder = class extends EventTarget {
          static isTypeSupported = () => true
          state = "inactive"
          start() { this.state = "recording" }
          stop() { this.state = "inactive" }
        }
      })
      await page.goto(`${URL}/conversas`)
      // By itself the list stays too, with what he opened in it.
      const first = page.getByRole("link", { name: /Geral/ })
      await first.evaluate((element) => { window.first = element })
      for (const width of [ 600, 744 ]) {
        await page.setViewportSize({ width, height: 1133 })
        await eventually(async () => await page.getByText("Escolha um canal ou uma conversa").count() === (width < WIDE ? 0 : 1), 3000)
        assert.ok(await first.evaluate((element) => element === window.first))
      }

      await page.getByRole("link", { name: /Horta/ }).click()
      const field = page.getByLabel("Mensagem para Horta")
      const talk = page.getByRole("log")
      const list = page.locator(".side")
      // Where a line is longer, so that turning it needs more of them.
      await page.setViewportSize({ width: 1180, height: 820 })
      const words = "Comprei terra nova e três vasos para a varanda. ".repeat(2)
      await field.fill(words)
      await field.evaluate((element) => { window.field = element })
      const whole = async () => {
        assert.equal(await field.inputValue(), words)
        assert.ok(await field.evaluate((element) => element === window.field && element === document.activeElement), "The same field, with the focus")
        // All the lines are in sight, once the field has grown.
        await eventually(() => field.evaluate((element) => element.scrollHeight <= element.clientHeight + 2), 2000)
        await eventually(() => talk.evaluate((part) => part.scrollHeight - part.scrollTop - part.clientHeight < 2), 2000)
        assert.deepEqual(await page.evaluate(outside), [])
      }
      await list.waitFor()
      await whole()
      for (const [ width, height ] of [ [ 744, 1133 ], [ 600, 900 ], [ 1133, 744 ], [ 390, 844 ], [ 844, 390 ] ]) {
        await page.setViewportSize({ width, height })
        await eventually(async () => await list.count() === (width < WIDE ? 0 : 1), 3000)
        await page.waitForTimeout(200)
        await whole()
        const { bottom } = await box(field)
        const nav = await box(page.locator("nav"))
        assert.ok(bottom <= (width < WIDE ? nav.top : height), `${width}: ${bottom}`)
        assert.equal(await page.locator(".conversation .back").isVisible(), width < WIDE)
      }

      // The recording goes on too.
      await field.fill("")
      await page.getByRole("button", { name: "Gravar áudio" }).click()
      const recording = page.locator(".recording:not(.still)")
      await recording.waitFor()
      for (const [ width, height ] of [ [ 390, 844 ], [ 1180, 820 ] ]) {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(300)
        assert.ok(await recording.isVisible(), `${width}`)
      }
      await page.getByRole("button", { name: "Descartar" }).click()
      await field.waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })

  test(`can be used on an iPhone lying down in ${type.name()}`, { timeout: 60000 }, async () => {
    const browser = await type.launch()
    try {
      const { page } = await open(browser, [ 844, 390 ], { hasTouch: true, isMobile: true })
      await page.goto(`${URL}/conversas`)
      await page.getByRole("link", { name: /Horta/ }).click()
      const field = page.getByLabel("Mensagem para Horta")
      const talk = page.getByRole("log")
      await field.waitFor()

      // The keyboard takes about half of the height.
      await page.evaluate(() => { window.keyboardAt = 190; visualViewport.dispatchEvent(new Event("resize")) })
      await page.waitForTimeout(200)
      const messages = await box(talk)
      assert.ok((await box(field)).bottom <= 190)
      assert.ok(messages.height >= 90, `${messages.height}`)
      if (shots) await page.screenshot({ path: join(shots, `${type.name()}-844x390-teclado-light.png`), clip: { x: 0, y: 0, width: 844, height: 190 } })

      // Only Chromium can make up the camera, which is at one side, and the line at the bottom.
      if (type !== chromium) return
      await page.evaluate(() => { window.keyboardAt = undefined })
      await (await page.context().newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: { left: 47, right: 47, bottom: 21 } })
      for (const address of [ "/", "/tarefas", "/calendario", path(page) ]) {
        await page.goto(URL + address)
        await page.locator("main h1").last().waitFor()
        await page.waitForTimeout(200)
        const covered = await page.evaluate(() => [ ...document.querySelectorAll("nav a, nav button, main h1, main p, main time, main textarea, main form button, main .to-search") ]
          .filter((part) => part.offsetWidth && !part.closest(".visually-hidden") && (part.getBoundingClientRect().left < 47 || part.getBoundingClientRect().right > innerWidth - 47)).map((part) => part.outerHTML.slice(0, 90)))
        // The magnifier has room around it that can be touched and isn't seen.
        assert.deepEqual(covered.filter((part) => !part.includes("to-search")), [], address)
        assert.ok((await page.locator("nav a, nav button").evaluateAll((all) => Math.max(...all.map((part) => part.getBoundingClientRect().bottom)))) <= 390 - 21)
        if (shots) await page.screenshot({ path: join(shots, `chromium-844x390-camera-${address.split("/")[1] || "inicio"}.png`) })
      }
      assert.ok((await box(field)).bottom <= 390 - 21)
    } finally {
      await browser.close()
    }
  })

  test(`says that a conversation is gone in ${type.name()}`, { timeout: 120000 }, async () => {
    await run("runner", "Channel.add('passageira', 'Passageira').messages.create!(author: 'assistant', state: 'done', text: 'Oi', sent_at: Time.current)")
    const browser = await type.launch()
    try {
      const both = await Promise.all([ [ 390, 844 ], [ 1180, 820 ] ].map((size) => open(browser, size)))
      let address
      for (const { page } of both) {
        await page.goto(`${URL}/conversas`)
        await page.getByRole("link", { name: /Passageira/ }).click()
        await page.getByLabel("Mensagem para Passageira").fill("Ia dizer")
        address = page.url()
      }
      // While it is open, and then from an old notification.
      await run("runner", "Channel.find_by!(key: 'passageira').destroy!")
      for (const again of [ false, true ]) {
        for (const { page, errors } of both) {
          if (again) await page.goto(address)
          const gone = page.getByRole("heading", { name: "Esta conversa não existe mais." })
          await gone.waitFor()
          assert.equal(await page.getByText("Não encontrei esta página").count(), 0)
          assert.equal(await page.getByRole("link", { name: /Passageira/ }).count(), 0)
          if (!again) continue
          await gone.locator("~ p").getByRole("link", { name: "Conversas" }).click()
          await page.getByRole("link", { name: /Horta/ }).waitFor()
          assert.equal(path(page), "/conversas")
          assert.deepEqual(errors, [])
        }
      }
      // One that was made on another device may not have arrived yet, and isn't gone.
      const { page } = both[0]
      let answer
      await page.route("**/api/v1/changes*", async (route) => { await new Promise((resolve) => { answer = resolve }); await route.continue() }, { times: 1 })
      await page.goto(address, { waitUntil: "commit" })
      await page.getByText("Procurando esta conversa…").waitFor()
      answer()
      await page.getByText("Esta conversa não existe mais.").waitFor()
    } finally {
      await browser.close()
    }
  })
}
