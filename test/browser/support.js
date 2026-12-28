// Runs Lifeboard with a copy of the made-up vault, for the tests that open it
// in real browsers. Each test file has its own server.
import { after, before } from "node:test"
import { spawn } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// The same as the server's. Otherwise, for some hours of the day, the browser
// and the server wouldn't agree on what "today" is.
process.env.TZ = "America/Sao_Paulo"

export const PORT = Number(process.env.LIFEBOARD_TEST_PORT ?? 3499)
export const URL = `http://localhost:${PORT}`
// Contexts that change things need it: newContext({ extraHTTPHeaders: OWNER }).
export const OWNER = { "Tailscale-User-Login": "dona@example.com" }

export const dir = mkdtempSync(join(tmpdir(), "lifeboard-"))
// Tests can add settings here before the server starts.
export const env = {
  ...process.env, PORT: String(PORT), LIFEBOARD_CONFIG_DIR: dir, LIFEBOARD_DATA_DIR: join(dir, "data"),
  LIFEBOARD_VAULT_PATH: join(dir, "vault"), LIFEBOARD_HOSTS: "localhost", LIFEBOARD_OWNER: OWNER["Tailscale-User-Login"],
  // Nobody answers there, so tests never ask the real one.
  LIFEBOARD_WEATHER_URL: "http://127.0.0.1:9"
}

const day = (offset) => {
  const now = new Date()
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
  return [ date.getFullYear(), date.getMonth() + 1, date.getDate() ].map((part) => String(part).padStart(2, "0")).join("-")
}
export const iso = day(0)
export const isoYesterday = day(-1)
export const isoTomorrow = day(1)

export function writeDaily(date, text) {
  const file = join(dir, `vault/Journal/${date.slice(0, 4)}/${date.slice(5, 7)}/${date}.md`)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, text)
}

let server

before(() => {
  writeFileSync(join(dir, "root_key"), "ab".repeat(32), { mode: 0o600 })
  cpSync("test/fixtures/vault", join(dir, "vault"), { recursive: true })
})
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }) })

export async function serve() {
  server = spawn("bin/serve", { env, stdio: process.env.DEBUG_SERVER ? "inherit" : "ignore" })
  await eventually(async () => (await (await fetch(`${URL}/api/v1/changes`)).json()).source.read_at, 60000)
}

export async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return
  const exited = new Promise((resolve) => server.once("exit", resolve))
  server.kill("SIGTERM")
  await exited
}

// Errors in the page, without the ones WebKit reports for downloads that were
// still going on when the test left the page.
export function errorsIn(page) {
  const errors = []
  page.on("pageerror", ({ message }) => {
    if (!/^Context is stopped$|\/api\/v1\/\S+ due to access control checks\.$/.test(message)) errors.push(message)
  })
  return errors
}

export async function eventually(check, timeout = 15000) {
  const limit = Date.now() + timeout
  for (;;) {
    if (await Promise.resolve().then(check).catch(() => false)) return
    if (Date.now() > limit) throw new Error(`Timed out: ${check}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}
