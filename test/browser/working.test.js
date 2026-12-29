// What shows while the assistant works, in two conversations at the same time.
import { before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, OWNER, serve, URL } from "./support.js"

const run = (...command) => new Promise((resolve, reject) => {
  spawn("bin/rails", command, { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command}: ${code}`)))
})
const call = async (method, path, body) => {
  const headers = { Authorization: `Bearer ${readFileSync(join(dir, "access"), "utf8")}`, "Content-Type": "application/json" }
  const response = await fetch(`${URL}/api/v1/assistant/${path}`, { method, headers, body: JSON.stringify(body) })
  assert.ok(response.ok, `${method} ${path}: ${response.status}`)
}
const work = (channel, working) => call("PATCH", `channels/${channel}`, { working })
const doing = (channel, doing) => call("PUT", `channels/${channel}/doing`, { doing })

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

before(async () => {
  await serve()
  for (const channel of [ "notas,Notas", "blog,Blog" ]) await run(`chat:channel[${channel}]`)
  await run(`chat:access[${join(dir, "access")}]`)
  for (const channel of [ "notas", "blog" ]) await call("POST", "messages", { channel, text: "Tudo certo por aqui." })
})

for (const type of [ chromium, webkit ]) {
  test(`shows what the assistant is up to in ${type.name()}`, { timeout: 180000 }, async () => {
    const browser = await type.launch()
    const open = async (width, height, more = {}) => {
      const context = await browser.newContext({ viewport: { width, height }, extraHTTPHeaders: OWNER, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block", ...more })
      const page = await context.newPage()
      page.errors = errorsIn(page)
      return page
    }
    const shot = async (page, name) => {
      if (!shots) return
      // The screen slides in.
      await page.waitForTimeout(500)
      await page.screenshot({ path: join(shots, `${type.name()}-${name}.png`) })
    }
    const phrase = (part) => part.locator("[aria-hidden=true]").first().innerText()
    const row = (page, name) => page.locator(".channels li", { has: page.getByText(name, { exact: true }) }).locator("p")
    try {
      // Each one has its own time.
      const phone = await open(390, 844)
      await phone.goto(`${URL}/conversas`)
      const [ notes, blog ] = [ row(phone, "Notas"), row(phone, "Blog") ]
      await notes.waitFor()
      await work("notas", true)
      await notes.locator("[aria-hidden=true]").waitFor()
      assert.equal(await blog.innerText(), "Tudo certo por aqui.")
      await phone.waitForTimeout(4000)
      await work("blog", true)
      await blog.locator("[aria-hidden=true]").waitFor()
      const [ first, second ] = [ await phrase(notes), await phrase(blog) ]
      for (const said of [ first, second ]) assert.match(said, /^Dobby .+…$/)
      await shot(phone, "1-two")
      // A screen reader gets the same words all the time.
      await phone.getByRole("link", { name: /^Notas.*Dobby está trabalhando( Não lidas: 1)?$/ }).waitFor()
      await eventually(async () => await phrase(notes) !== first, 8000)
      assert.equal(await phrase(blog), second)
      await phone.getByRole("link", { name: /^Notas.*Dobby está trabalhando( Não lidas: 1)?$/ }).waitFor()
      await eventually(async () => await phrase(blog) !== second, 8000)

      // What it does in one says nothing of the other.
      const looking = /aparatando|Sala Precisa…|guelricho|Malfoy…|Mundungo|atrás da porta/
      await doing("blog", "searching")
      await eventually(async () => looking.test(await phrase(blog)), 3000)
      assert.doesNotMatch(await phrase(notes), /aparatando|guelricho|Mundungo|atrás da porta/)
      await doing("blog", "retrying")
      await eventually(async () => /mau!|forno|ferro/.test(await phrase(blog)), 3000)
      await shot(phone, "6-retrying")
      await doing("blog", null)
      await eventually(async () => !/mau!|forno|ferro/.test(await phrase(blog)), 3000)

      // The same phrase in both places of a tablet, also when it changes.
      const tablet = await open(1180, 820)
      await tablet.goto(`${URL}/conversas`)
      await tablet.getByRole("link", { name: /^Blog/ }).click()
      await tablet.locator(".working").waitFor()
      const seen = await tablet.evaluate(async () => {
        const pairs = new Set()
        for (let time = 0; time < 120; time += 1) {
          const said = [ ".working", ".side [aria-current=page] p" ].map((place) => document.querySelector(`${place} [aria-hidden=true]`).textContent)
          pairs.add(said.join("|"))
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        return [ ...pairs ].map((pair) => pair.split("|"))
      })
      assert.ok(seen.length > 1, "it changed")
      for (const [ here, there ] of seen) assert.equal(here, there)
      await shot(tablet, "2-both-places")

      // The longest ones fit in a small phone, and nothing moves when they change.
      const small = await open(320, 640)
      await small.addInitScript(() => { Math.random = () => 0.6 })
      await small.goto(`${URL}/conversas`)
      await row(small, "Notas").locator("[aria-hidden=true]").waitFor()
      await shot(small, "3-small-list")
      assert.ok(await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.equal(await row(small, "Notas").evaluate((line) => line.getClientRects().length && Math.round(line.offsetHeight / parseFloat(getComputedStyle(line).lineHeight))), 1)
      await small.getByRole("link", { name: /^Notas/ }).click()
      const status = small.locator(".working")
      await status.waitFor()
      const place = async () => [ await status.boundingBox(), await small.locator(".bubble").last().boundingBox() ]
      const [ said, before ] = [ await phrase(status), await place() ]
      assert.match(said, /banquete|Grifinória/)
      await shot(small, "4-small-conversation")
      await eventually(async () => await phrase(status) !== said, 12000)
      assert.match(await phrase(status), /banquete|Grifinória/)
      assert.deepEqual(await place(), before)
      assert.ok(await small.evaluate(() => document.querySelector(".talk").scrollWidth <= document.querySelector(".talk").clientWidth))

      // After 30 seconds, others. The end of one leaves the other working.
      const socks = /meias|gorro|Natal|Dumbledore|Winky|Monstro/
      await eventually(async () => socks.test(await phrase(notes)) && socks.test(await phrase(blog)), 20000)
      await shot(phone, "5-long")
      await work("notas", false)
      await eventually(async () => await notes.innerText() === "Tudo certo por aqui.")
      assert.match(await phrase(blog), socks)
      await status.waitFor({ state: "detached" })
      await work("blog", false)
      await eventually(async () => await blog.innerText() === "Tudo certo por aqui.")
      for (const page of [ phone, tablet, small ]) assert.deepEqual(page.errors, [])
    } finally {
      await browser.close()
      await work("notas", false)
      await work("blog", false)
    }
  })
}
