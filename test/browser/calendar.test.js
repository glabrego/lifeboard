// The month and the list of days, which move together. In each state, the day that is
// marked has to be the one under the header, and its mark has to be whole.
import { before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { env, errorsIn, eventually, iso, OWNER, serve, stop, URL } from "./support.js"

const run = (code) => new Promise((resolve, reject) => {
  spawn("bin/rails", [ "runner", code ], { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (status) => status === 0 ? resolve() : reject(new Error(`runner: ${status}`)))
})
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

before(async () => {
  await serve()
  // A year and a half, with a free day in each four and one more event on some of them.
  await run(`
    calendar = Calendar.create!(external_id: "made-up", name: "Pessoal", kind: "details", followed: true, counts: true)
    zone, today = ActiveSupport::TimeZone["America/Sao_Paulo"], Date.new(${iso.split("-").map(Number)})
    rows = (-360..175).flat_map do |i|
      next [] if i % 4 == 2
      Array.new(1 + i % 5) do |n|
        starts = zone.local(*(today + i).then { [ _1.year, _1.month, _1.day ] }, 8 + n * 2)
        { external_id: "e#{i}-#{n}", series_id: "e#{i}-#{n}", title: "Oficina #{n} de um dia inventado", location: ("Rua Dois, 2" if n.odd?), starts_at: starts, ends_at: starts + (1 + n % 3).hours }
      end
    end
    rows.each { |row| calendar.events.create!(row) }
  `)
})

// The days around come first, and the others a moment later.
const drawn = async (page) => {
  await page.getByText("O Lifeboard lê até aqui").waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
}

const open = async (browser, [ width, height ], more = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block", ...more })
  const page = await context.newPage()
  const errors = errorsIn(page)
  await page.goto(`${URL}/calendario`)
  await drawn(page)
  return { page, errors }
}

// What he sees, and never what the code thinks.
const look = (page) => page.evaluate(() => {
  const box = (part) => part.getBoundingClientRect()
  const sheet = document.querySelector(".sheet"), days = [ ...document.querySelectorAll(".agenda section") ]
  const cells = [ ...document.querySelectorAll(".week button") ], marked = cells.filter((cell) => cell.ariaPressed === "true")
  const row = box(document.querySelector(".week")).height
  const beside = box(document.querySelector(".agenda")).left > box(sheet).left + 100
  const bottom = beside ? box(document.querySelector(".agenda")).top + scrollY + parseFloat(getComputedStyle(document.querySelector(".agenda")).paddingTop) : box(sheet).bottom
  const left = box(days[0]).left + 100
  const under = document.elementFromPoint(left, bottom + 1.5)?.closest(".agenda section")
  const at = days.indexOf(under)
  return {
    marked: cells.indexOf(marked[0]), count: marked.length, under: at, offset: under ? bottom - box(under).top : undefined,
    // The mark goes 3 px out of the day.
    ring: { above: box(marked[0]).top - 3 - box(document.querySelector(".calendar-top")).bottom, below: box(document.querySelector(".legend")).top - box(marked[0]).bottom - 3 },
    folded: beside ? 0 : box(sheet).bottom < box(document.querySelector(".calendar-top")).bottom + row * 2, height: box(sheet).bottom - box(document.querySelector(".calendar-top")).bottom, row,
    open: cells.filter((cell) => !cell.closest("[inert]")).length, title: document.querySelector(".turn-month h2").innerText.trim(), y: scrollY
  }
})

const check = async (page, where) => {
  const seen = await look(page)
  const said = `${where}: ${JSON.stringify(seen)}`
  assert.equal(seen.count, 1, said)
  assert.equal(seen.under, seen.marked, said)
  assert.ok(seen.ring.above >= -.1 && seen.ring.below >= -.1, said)
  return seen
}
const rested = (page) => page.waitForTimeout(700)
const wheel = async (page, times, by, pause = 25) => { for (let i = 0; i < times; i += 1) { await page.mouse.wheel(0, by); await page.waitForTimeout(pause) } }

for (const type of [ chromium, webkit ]) {
  test(`folds the month into a week that follows the list in ${type.name()}`, { timeout: 180000 }, async () => {
    const browser = await type.launch()
    try {
      const { page, errors } = await open(browser, [ 390, 844 ])
      const button = (name) => page.getByRole("button", { name, exact: true })
      const shot = async (name) => { if (shots) for (const colorScheme of [ "light", "dark" ]) { await page.emulateMedia({ colorScheme }); await page.screenshot({ path: join(shots, `${type.name()}-${name}-${colorScheme}.png`) }) } }
      const today = await check(page, "opens")
      assert.deepEqual([ today.marked, today.folded, Math.abs(today.offset) < 2 ], [ 360, false, true ])
      assert.equal(await page.locator(".week [aria-pressed=true]").getAttribute("aria-current"), "date")
      assert.ok(today.open >= 28 && today.open <= 42, "Only the days in sight can be reached")
      await shot("aberto")

      // While it folds, the day at the top is the same.
      await page.mouse.move(190, 700)
      await wheel(page, 3, 40, 40)
      await eventually(async () => { const { height } = await look(page); return height < today.height - 80 }, 3000)
      const folding = await check(page, "folding")
      assert.ok(Math.abs(folding.offset - today.offset) < 2 && folding.marked === 360)
      await rested(page)
      const settled = await check(page, "never half folded")
      assert.ok(settled.folded || settled.height === today.height, `${settled.height}`)

      await wheel(page, 14, 90)
      await rested(page)
      const week = await check(page, "a week")
      assert.ok(week.folded && week.marked > 360 && week.open <= 7)
      await shot("semana")

      // Up is the day before, with the week still folded, and far away it is still right.
      await wheel(page, 60, -300, 16)
      await rested(page)
      const past = await check(page, "the past")
      assert.ok(past.folded && past.marked < 360)

      // The days of the strip, the arrows and the name of the month.
      const before = past.marked
      await page.locator(".week button[aria-pressed=true]").evaluate((cell) => (cell.nextElementSibling?.matches("button") ? cell.nextElementSibling : cell.previousElementSibling).click())
      await page.waitForTimeout(1200)
      const tapped = await check(page, "a tap on a day")
      assert.ok(Math.abs(tapped.marked - before) === 1 && Math.abs(tapped.offset) < 2)
      await button("Próxima semana").click()
      await page.waitForTimeout(1500)
      assert.equal((await check(page, "the next week")).marked, tapped.marked + 7)
      await page.locator(".turn-month h2 button").click()
      await rested(page)
      const open_again = await check(page, "open again")
      assert.deepEqual([ open_again.folded, open_again.marked ], [ false, tapped.marked + 7 ])
      await button("Mês anterior").click()
      await rested(page)
      const month = await check(page, "the month before")
      assert.ok(!month.folded && month.title !== open_again.title)
      assert.match(await page.locator(".week [aria-pressed=true]").innerText(), /^1\b/)

      // Pulling it, and turning it sideways.
      const pull = async (x, y, toX, toY) => {
        await page.mouse.move(x, y)
        await page.mouse.down()
        for (let i = 1; i <= 8; i += 1) { await page.mouse.move(x + (toX - x) * i / 8, y + (toY - y) * i / 8); await page.waitForTimeout(16) }
        await page.mouse.up()
        await rested(page)
      }
      await pull(190, 330, 190, 120)
      const pulled = await check(page, "pulled up")
      assert.deepEqual([ pulled.folded, pulled.marked ], [ true, month.marked ])
      await pull(190, 100, 190, 340)
      const back = await check(page, "pulled down")
      assert.deepEqual([ back.folded, back.marked ], [ false, month.marked ])
      await pull(300, 200, 120, 205)
      assert.equal((await check(page, "to the side")).title, open_again.title)

      // Today, from anywhere, and with a tap on the tab too.
      for (const way of [ button("Hoje"), page.getByRole("link", { name: "Calendário" }) ]) {
        await page.mouse.move(190, 700)
        await wheel(page, 20, 200)
        await way.click()
        await rested(page)
        const now = await check(page, "today")
        assert.deepEqual([ now.marked, now.folded, Math.abs(now.offset) < 2 ], [ 360, false, true ])
      }

      // Both ends. At the beginning there is nothing above, so the month opens.
      await page.evaluate(() => scrollTo(0, 1e7))
      await rested(page)
      const end = await check(page, "the end")
      assert.equal(end.marked, 540)
      await shot("fim")
      await page.evaluate(() => scrollTo(0, 0))
      await rested(page)
      assert.deepEqual([ (await check(page, "the beginning")).marked, (await look(page)).folded ], [ 0, false ])
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })

  test(`comes back from an event to the same place in ${type.name()}`, { timeout: 90000 }, async () => {
    const browser = await type.launch()
    try {
      const { page, errors } = await open(browser, [ 390, 844 ])
      await page.mouse.move(190, 600)
      await wheel(page, 25, 120)
      await rested(page)
      const place = await check(page, "before")
      const event = page.locator(".agenda section a").filter({ visible: true })
      for (const way of [ () => page.goBack(), () => page.locator(".back").click() ]) {
        await event.evaluateAll((links) => links.find((link) => link.getBoundingClientRect().top > 300).click())
        await page.locator(".back").waitFor()
        assert.equal(await page.evaluate(() => scrollY), 0)
        await way()
        await drawn(page)
        const again = await check(page, "after")
        assert.deepEqual([ again.marked, again.folded ], [ place.marked, true ])
        assert.ok(Math.abs(again.y - place.y) < 3, `${again.y} and ${place.y}`)
      }

      // News, a notice and a window that changes don't take him away from what he reads. At noon, because
      // after 23:00 it would also be in the next day.
      await run(`Calendar.sole.events.create!(external_id: "new", series_id: "new", title: "Chegou agora", starts_at: 300.days.ago.noon, ends_at: 300.days.ago.noon + 1.hour)`)
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      await eventually(async () => await page.getByText("Chegou agora").count() === 1)
      await rested(page)
      const fresh = await check(page, "with news")
      assert.ok(fresh.marked === place.marked && Math.abs(fresh.offset - place.offset) < 3 && fresh.y > place.y + 20, `${JSON.stringify(fresh)}`)
      await page.setViewportSize({ width: 402, height: 787 })
      await rested(page)
      assert.equal((await check(page, "another size")).marked, place.marked)
      await stop()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      await page.getByText("Sem conexão com o Lifeboard").waitFor()
      await rested(page)
      assert.equal((await check(page, "offline")).marked, place.marked)
      if (shots) await page.screenshot({ path: join(shots, `${type.name()}-sem-conexao.png`) })
      await serve()
      await run(`Calendar.sole.events.find_by!(external_id: "new").destroy!`)

      // From another screen, it opens today.
      await page.getByRole("link", { name: "Tarefas" }).click()
      await page.getByRole("heading", { name: "Tarefas" }).waitFor()
      await page.getByRole("link", { name: "Calendário" }).click()
      await drawn(page)
      assert.deepEqual([ (await check(page, "another day")).marked, (await look(page)).folded ], [ 360, false ])

      // He doesn't have to wait for the whole list, neither to go far nor to scroll.
      for (const go of [ async () => { for (let i = 0; i < 5; i += 1) await page.getByRole("button", { name: "Mês anterior" }).click() }, () => wheel(page, 30, 300, 10), () => wheel(page, 30, -300, 10) ]) {
        await page.goto(`${URL}/calendario`)
        await page.locator(".agenda section").first().waitFor({ state: "attached" })
        await page.mouse.move(190, 700)
        await go()
        await drawn(page)
        await rested(page)
        assert.notEqual((await check(page, `soon: ${go}`)).marked, 360)
      }
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })

  // A busy phone tells late that a thrown list is still moving, and nothing may stop it.
  test(`lets the list go on when the page is busy in ${type.name()}`, { timeout: 90000 }, async () => {
    const browser = await type.launch()
    try {
      const { page, errors } = await open(browser, [ 390, 844 ])
      await page.evaluate(() => {
        const real = window.scrollTo
        window.scrollTo = (...where) => { if (window.moving) window.stopped += 1; real.apply(window, where) }
        addEventListener("scroll", () => { const until = performance.now() + (window.moving ? 220 : 0); while (performance.now() < until); }, { passive: true })
        addEventListener("scrollend", () => { window.moving = false })
      })
      for (let i = 0; i < 3; i += 1) {
        await page.getByRole("button", { name: "Hoje" }).click()
        await rested(page)
        // By itself, as after the finger leaves.
        await page.evaluate(() => { window.stopped = 0; window.moving = true; scrollBy({ top: 700, behavior: "smooth" }) })
        await eventually(() => page.evaluate(() => !window.moving))
        assert.equal(await page.evaluate(() => window.stopped), 0)
        await rested(page)
        const seen = await check(page, "moved while busy")
        assert.ok(seen.folded && seen.marked > 360, JSON.stringify(seen))
      }
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  })

  test(`takes the place it has in ${type.name()}`, { timeout: 90000 }, async () => {
    const browser = await type.launch()
    try {
      for (const size of [ [ 375, 667 ], [ 390, 844 ], [ 820, 1180 ], [ 1180, 820 ], [ 844, 390 ] ]) {
        const { page, errors } = await open(browser, size)
        const where = size.join("x")
        const first = await check(page, where)
        // Lying down it opens as a week, and beside the list it never folds.
        assert.equal(first.folded, size[1] === 390 ? true : size[0] >= 1000 ? 0 : false, where)
        const title = page.locator(".turn-month h2 button")
        // The longest name, with the year of another one, where there is little room.
        for (let i = 0; i < 12 && size[0] < 744; i += 1) {
          assert.ok(await title.evaluate((button) => button.scrollWidth <= button.clientWidth && button.getBoundingClientRect().right <= button.closest("h2").nextElementSibling.getBoundingClientRect().left + 1), `${where}: ${await title.innerText()}`)
          await page.getByRole("button", { name: /anterior$/ }).click()
          await page.waitForTimeout(60)
        }
        await page.getByRole("button", { name: "Hoje" }).click()
        await rested(page)
        await page.mouse.move(size[0] - 100, size[1] - 100)
        await wheel(page, 14, 90)
        await rested(page)
        const later = await check(page, `${where}, later`)
        assert.ok(later.marked > 360 && Boolean(later.folded) === size[0] < 1000, where)
        if (size[1] === 390) {
          await title.click()
          await rested(page)
          assert.ok((await look(page)).height < 330 && await title.isVisible(), "The way to close it is in sight")
          await check(page, `${where}, open`)
        }
        if (shots) await page.screenshot({ path: join(shots, `${type.name()}-${where}.png`) })
        assert.deepEqual(errors, [])
        await page.context().close()
      }
    } finally {
      await browser.close()
    }
  })
}

// A finger that touches, moves and leaves without stopping, which throws the list. The
// gesture that Chromium makes up by itself doesn't reach the page on Linux.
const swipe = async (page, y, byX, byY, time) => {
  const devtools = await page.context().newCDPSession(page)
  const touch = (type, ...touchPoints) => devtools.send("Input.dispatchTouchEvent", { type, touchPoints })
  const steps = Math.max(4, Math.round(time / 16))
  await touch("touchStart", { x: 190, y })
  for (let i = 1; i <= steps; i += 1) {
    await touch("touchMove", { x: 190 + byX * i / steps, y: y + byY * i / steps })
    await page.waitForTimeout(16)
  }
  await touch("touchEnd")
  await devtools.detach()
}

// Only Chromium can make up a finger.
test("follows the finger", { timeout: 60000 }, async () => {
  const browser = await chromium.launch()
  try {
    const { page } = await open(browser, [ 390, 844 ], { hasTouch: true, isMobile: true })
    const throwIt = async (...how) => { await swipe(page, ...how); await page.waitForTimeout(2500) }
    await throwIt(700, 0, -500, 200)
    const week = await check(page, "thrown")
    assert.ok(week.folded && week.marked > 360, JSON.stringify(week))
    await throwIt(300, 0, 300, 120)
    assert.ok((await check(page, "back")).folded)
    const { marked } = await look(page)
    await throwIt(100, 0, 260, 370)
    assert.deepEqual([ (await check(page, "opened")).folded, (await look(page)).marked ], [ false, marked ])
    await throwIt(330, 0, -240, 340)
    assert.deepEqual([ (await check(page, "closed")).folded, (await look(page)).marked ], [ true, marked ])
    const day = page.locator(".week:not([inert]) button").last()
    const label = await day.getAttribute("aria-label")
    await day.tap()
    await page.waitForTimeout(1500)
    await check(page, "tapped")
    assert.equal(await page.locator(".week [aria-pressed=true]").getAttribute("aria-label"), label)
  } finally {
    await browser.close()
  }
})
