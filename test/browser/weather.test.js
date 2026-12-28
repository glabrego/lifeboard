// Reads the weather from a made-up Open-Meteo and shows it in real browsers.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { dir, env, errorsIn, eventually, iso, serve, stop, PORT, URL, writeDaily } from "./support.js"

const WEATHER = `http://127.0.0.1:${PORT + 200}`
env.LIFEBOARD_WEATHER_URL = WEATHER

const running = spawn("bundle", [ "exec", "ruby", "test/support/fake_weather.rb", String(PORT + 200) ], { stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
after(() => running.kill("SIGKILL"))

const read = () => new Promise((resolve, reject) => {
  spawn("bin/rails", [ "runner", "ReadForecastJob.perform_now" ], { env: { ...env, RAILS_ENV: "production" }, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
    .once("exit", (code) => code === 0 ? resolve() : reject(new Error(`runner: ${code}`)))
})

for (const browserType of [ chromium, webkit ]) {
  test(`shows the next hours of weather in ${browserType.name()}`, { timeout: 180000 }, async () => {
    await eventually(async () => (await fetch(`${WEATHER}/v1/search?name=x`)).ok, 30000)
    writeDaily(iso, `---\ndate: ${iso}\nweather: "Longe → Vila Inventada, Brasil 9°C-18°C ☀️"\n---\n\n## Log\n\n- 08:00 — Acordei #log/casa\n`)
    await serve()
    const browser = await browserType.launch()
    try {
      const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "America/Sao_Paulo", locale: "pt-BR" })).newPage()
      const errors = errorsIn(page)
      const top = () => page.locator(".log li").first().evaluate((entry) => entry.getBoundingClientRect().top)

      // Until there is a forecast, the line of the note is there.
      await page.goto(URL)
      await page.getByText("Longe → Vila Inventada, Brasil 9°C-18°C ☀️").waitFor()
      const before = await top()

      await read()
      await page.evaluate(() => window.dispatchEvent(new Event("online")))
      const line = page.locator(".weather summary")
      await line.waitFor()
      assert.match(await line.innerText(), /^Vila Inventada, 2[12]° · chuva d(as|a) .+ (às \d+h|à 1h|à meia-noite)$/)
      assert.ok(Math.abs(await top() - before) <= 1, `the log moved ${await top() - before}px`)
      const { width, height } = await line.boundingBox()
      assert.ok(width > 300 && height >= 44, `${width} x ${height}`)

      await line.click()
      const bars = page.locator(".rain li")
      assert.equal(await bars.count(), 12)
      assert.match(await bars.nth(4).innerText(), /^\d+h: 80% de chance de chuva, 3,2 mm, 21°$/m)
      const heights = await bars.locator("i").evaluateAll((all) => all.map((bar) => Math.round(bar.getBoundingClientRect().height)))
      assert.ok(heights[4] > heights[0] * 4, heights.join())
      assert.equal(await page.locator(".rain .heavy").count(), 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

      // Without the server the last forecast is still there.
      await stop()
      await page.reload()
      await line.waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
      await stop()
      rmSync(join(dir, "data"), { recursive: true, force: true })
    }
  })
}
