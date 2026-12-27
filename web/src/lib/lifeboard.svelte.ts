import { liveQuery } from "dexie"
import { inOrder } from "./coffee"
import { isoDate } from "./dates"
import { clearDatabase, db, type Brew, type Coffee, type Copy } from "./db"
import { Outdated, sync } from "./sync"

const LEFT = "lifeboard-left"
const EVERY = 60000

// Everything the screens show. It mirrors the copy on this device, so screens
// react to any change in it, wherever it came from.
class Lifeboard {
  coffees = $state.raw<Coffee[]>([])
  brews = $state.raw<Brew[]>([])
  copy = $state.raw<Copy>()
  today = $state(isoDate(new Date()))
  offline = $state(false)
  syncing = $state(false)
  left = $state(localStorage.getItem(LEFT) !== null)

  coffeesById = $derived(new Map(this.coffees.map((coffee) => [ coffee.id, coffee ])))
  brewsByCoffee = $derived(Map.groupBy(this.brews, (brew) => brew.coffee_id))

  #running: Promise<void> | undefined
  #newVersion = false

  // Resolves once the copy on the device is in memory, without the network.
  async start(): Promise<void> {
    // Finishes a removal that was interrupted, for example by closing the app.
    if (this.left) await clearDatabase(db)

    const loaded = new Promise<void>((resolve, reject) => {
      liveQuery(() => db.transaction("r", db.coffees, db.brews, db.state, () =>
        Promise.all([ db.coffees.toArray(), db.brews.toArray(), db.state.get("copy") ])
      )).subscribe({
        next: ([ coffees, brews, copy ]) => {
          this.coffees = coffees
          this.brews = brews.sort(inOrder)
          this.copy = copy
          resolve()
        },
        error: reject
      })
    })

    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.#wake() })
    window.addEventListener("online", () => this.refresh())
    window.addEventListener("storage", ({ key }) => {
      // Another tab removed the data or brought it back.
      if (key === LEFT) this.left = localStorage.getItem(LEFT) !== null
    })
    setInterval(() => { if (!document.hidden) this.#wake() }, EVERY)
    this.#keepApplication()
    this.refresh()
    return loaded
  }

  refresh(): Promise<void> {
    if (this.left) return Promise.resolve()
    return this.#running ??= this.#sync().finally(() => { this.#running = undefined })
  }

  // Removes everything from this device and stays out until asked to return.
  // The copy is only undefined, and reported as removed, once it is gone.
  async leave(): Promise<void> {
    localStorage.setItem(LEFT, "")
    this.left = true
    await this.#running
    await clearDatabase(db)
  }

  async comeBack(): Promise<void> {
    localStorage.removeItem(LEFT)
    this.left = false
    await this.refresh()
  }

  async #sync() {
    this.syncing = true
    try {
      await sync(db)
      this.offline = false
      navigator.storage?.persist?.()
      // The data was removed, here or in another tab, during this update.
      if (localStorage.getItem(LEFT) !== null) await clearDatabase(db)
    } catch (error) {
      if (error instanceof Outdated) await this.#update()
      else this.offline = true
    } finally {
      this.syncing = false
    }
  }

  #wake() {
    // A new version waits for the next time Lifeboard is opened, so the screen
    // never changes while it is being read.
    if (this.#newVersion) return location.reload()
    this.today = isoDate(new Date())
    this.refresh()
  }

  async #keepApplication() {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return

    const updating = navigator.serviceWorker.controller !== null
    navigator.serviceWorker.addEventListener("controllerchange", () => { this.#newVersion ||= updating })
    await navigator.serviceWorker.register("/sw.js").catch(() => {})
  }

  async #update() {
    const registration = await navigator.serviceWorker?.getRegistration()
    await registration?.update().catch(() => {})
  }
}

export const lifeboard = new Lifeboard()
