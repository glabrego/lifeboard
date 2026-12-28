import { beforeEach, expect, test, vi } from "vitest"

const KEY = "BAEC_-8"
const requests: [ string, string, unknown ][] = []
const kept = new Map<string, string>()
let answer = "granted"

// A browser that keeps one subscription, made for one key.
const push = {
  current: null as null | { key: string, endpoint: string },
  view() {
    const { current } = push
    return current && {
      endpoint: current.endpoint, toJSON: () => ({ endpoint: current.endpoint, keys: { p256dh: "p", auth: "a" } }),
      unsubscribe: async () => { push.current = null; return true }
    }
  },
  getSubscription: async () => push.view(),
  async subscribe({ applicationServerKey }: { applicationServerKey: Uint8Array }) {
    const key = applicationServerKey.join()
    if (push.current && push.current.key !== key) throw new Error("InvalidStateError")
    push.current ??= { key, endpoint: `https://push.example.com/${crypto.randomUUID()}` }
    return push.view()
  }
}

vi.mock("../src/lib/api", () => ({ send: async (method: string, path: string, body: unknown) => {
  requests.push([ method, path, body ])
  return method === "GET" ? { public_key: KEY, channels: [] } : null
} }))
vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) }, removeItem: (key: string) => { kept.delete(key) } })
const registration = { pushManager: push }
vi.stubGlobal("navigator", { serviceWorker: { ready: Promise.resolve(registration), getRegistration: async () => registration } })
vi.stubGlobal("Notification", { permission: "default", requestPermission: async () => { Notification.permission = answer as NotificationPermission; return answer } })
vi.stubGlobal("window", { PushManager: {}, Notification })

declare const Notification: { permission: NotificationPermission }

const open = async () => {
  vi.resetModules()
  return (await import("../src/lib/notifications.svelte")).notifications
}
const sent = () => requests.splice(0).map(([ method, path ]) => `${method} ${path}`)

beforeEach(() => {
  kept.clear()
  requests.length = 0
  push.current = null
  answer = "granted"
  Notification.permission = "default"
})

test("turns on after asking, and tells the server where to send", async () => {
  const notifications = await open()
  expect(notifications.on).toBe(false)
  await notifications.turnOn(KEY)
  expect(notifications.on).toBe(true)
  expect(push.current!.key).toBe("4,1,2,255,239")
  expect(requests).toEqual([ [ "PUT", "/api/v1/push_subscription", { endpoint: push.current!.endpoint, p256dh: "p", auth: "a" } ] ])
})

test("stays off when he doesn't allow it", async () => {
  answer = "denied"
  const notifications = await open()
  await notifications.turnOn(KEY)
  expect([ notifications.on, notifications.permission, push.current ]).toEqual([ false, "denied", null ])
  expect(sent()).toEqual([])
})

test("confirms the subscription when it opens, and makes a new one if it is gone", async () => {
  await (await open()).turnOn(KEY)
  const first = push.current!.endpoint
  sent()
  await (await open()).load()
  expect(sent()).toEqual([ "GET /api/v1/notifications", "PUT /api/v1/push_subscription" ])
  expect(push.current!.endpoint).toBe(first)

  push.current = null
  await (await open()).load()
  expect(requests.at(-1)![2]).toMatchObject({ endpoint: push.current!.endpoint })
})

test("replaces a subscription made for another server", async () => {
  await (await open()).turnOn(KEY)
  push.current = { key: "1,2,3", endpoint: "https://push.example.com/old" }
  await (await open()).load()
  expect(push.current!.key).toBe("4,1,2,255,239")
})

test("doesn't subscribe by itself when it is off, or not allowed anymore", async () => {
  Notification.permission = "granted"
  const notifications = await open()
  await notifications.load()
  expect(push.current).toBeNull()

  await notifications.turnOn(KEY)
  push.current = null
  Notification.permission = "denied"
  await notifications.load()
  expect(push.current).toBeNull()
  expect(notifications.on).toBe(false)
})

test("turns off here and in the server", async () => {
  const notifications = await open()
  await notifications.turnOn(KEY)
  const { endpoint } = push.current!
  await notifications.turnOff()
  expect([ notifications.on, push.current ]).toEqual([ false, null ])
  expect(requests.at(-1)).toEqual([ "DELETE", "/api/v1/push_subscription", { endpoint } ])
  sent()
  const again = await open()
  await again.load()
  await again.turnOff()
  expect(sent()).toEqual([ "GET /api/v1/notifications" ])
})
