import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test, vi } from "vitest"

const source = readFileSync(join(import.meta.dirname, "../src/sw.js"), "utf8").replace("__BUILD__", '"test"').replace("__FILES__", "[]")

// The service worker with a made-up browser around it.
function start(pages: { focus: () => Promise<unknown>, postMessage: (message: unknown) => void }[] = []) {
  const handlers: Record<string, (event: unknown) => void> = {}
  const self = {
    addEventListener: (name: string, handler: (event: unknown) => void) => { handlers[name] = handler },
    registration: { showNotification: vi.fn(async () => {}) },
    clients: { matchAll: vi.fn(async () => pages), openWindow: vi.fn(async () => {}) }
  }
  new Function("self", source)(self)
  const dispatch = async (name: string, event: object) => {
    let work: Promise<unknown> | undefined
    handlers[name]!({ ...event, waitUntil: (promise: Promise<unknown>) => { work = promise } })
    await work
  }
  return { self, dispatch }
}

const news = { title: "Notas", body: "Anotado", path: "/conversas/7", tag: "channel-7" }

test("shows every push, in the place of the last one of the channel", async () => {
  const { self, dispatch } = start()
  await dispatch("push", { data: { json: () => news } })
  expect(self.registration.showNotification).toHaveBeenCalledExactlyOnceWith("Notas", { body: "Anotado", tag: "channel-7", renotify: true, data: { path: "/conversas/7" } })
})

test("a tap brings Lifeboard to the front and tells it where to go", async () => {
  const done: unknown[] = []
  const { self, dispatch } = start([ { focus: async () => { done.push("focus") }, postMessage: (message) => { done.push(message) } } ])
  const close = vi.fn()
  await dispatch("notificationclick", { notification: { close, data: { path: "/conversas/7" } } })
  expect(close).toHaveBeenCalled()
  expect(done).toEqual([ "focus", { open: "/conversas/7" } ])
  expect(self.clients.openWindow).not.toHaveBeenCalled()
})

test("a tap opens the conversation when Lifeboard is closed", async () => {
  const { self, dispatch } = start()
  await dispatch("notificationclick", { notification: { close: () => {}, data: { path: "/conversas/7" } } })
  expect(self.clients.openWindow).toHaveBeenCalledExactlyOnceWith("/conversas/7")
})
