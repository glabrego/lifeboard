import { send } from "./api"

export interface NotificationSettings { public_key: string, channels: { id: number, name: string, notifies: boolean }[] }

const WANTED = "lifeboard-notifications"
const SUBSCRIPTION = "/api/v1/push_subscription"

// Notifications on this device. The server decides when to send one, and
// web/src/sw.js shows it. See docs/decisions/0024-notifications.md
class Notifications {
  // On an iPhone, only when opened from the Home Screen.
  readonly supported = "PushManager" in window && "Notification" in window
  permission = $state<NotificationPermission>("default")
  #wanted = $state(localStorage.getItem(WANTED) !== null)
  on = $derived(this.#wanted && this.permission === "granted")

  constructor() { this.check() }

  // He can change it in the system at any time.
  check() { if (this.supported) this.permission = Notification.permission }

  // The browser can replace or drop a subscription by itself, so whenever the
  // settings are read this device confirms its own.
  async load(): Promise<NotificationSettings> {
    const settings = await send<NotificationSettings>("GET", "/api/v1/notifications")
    this.check()
    if (this.on) await this.#subscribe(settings.public_key)
    return settings
  }

  // Asking has to be the first thing after the tap, or an iPhone refuses.
  async turnOn(key: string) {
    this.permission = await Notification.requestPermission()
    if (this.permission !== "granted") return
    await this.#subscribe(key)
    localStorage.setItem(WANTED, "")
    this.#wanted = true
  }

  // Without a connection it still stops here, and the server finds out later.
  async turnOff() {
    if (!this.#wanted) return
    this.#wanted = false
    const registration = await navigator.serviceWorker?.getRegistration()
    const subscription = await registration?.pushManager.getSubscription()
    await subscription?.unsubscribe().catch(() => {})
    localStorage.removeItem(WANTED)
    if (subscription) await send("DELETE", SUBSCRIPTION, { endpoint: subscription.endpoint }).catch(() => {})
  }

  async #subscribe(key: string) {
    const { pushManager } = await navigator.serviceWorker.ready
    const subscribe = () => pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
    const subscription = await subscribe().catch(async () => {
      // There is one for another key, as when the server has a new database.
      await (await pushManager.getSubscription())?.unsubscribe()
      return subscribe()
    })
    const { endpoint, keys } = subscription.toJSON()
    await send("PUT", SUBSCRIPTION, { endpoint, ...keys })
  }
}

const bytes = (key: string) => Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0))

export const notifications = new Notifications()
