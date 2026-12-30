import { liveQuery } from "dexie"
import { send, Unreachable, type Method } from "./api"
import { inOrder } from "./coffee"
import { isoDate } from "./dates"
import { clearDatabase, db, type Brew, type Channel, type Coffee, type Command, type Copy, type Message, type Project } from "./db"
import { doing } from "./doing.svelte"
import { withEdits, type Appointment } from "./events"
import { photoDigests } from "./files"
import { IMAGES, keepImages, type Progress } from "./images"
import { assemble, digests, type LogDay } from "./log"
import { notifications } from "./notifications.svelte"
import { holding } from "./recording.svelte"
import { router } from "./router.svelte"
import { Outdated, sync } from "./sync"
import { withProjects, type ProjectTask } from "./tasks"
import { workouts } from "./workouts"

const LEFT = "lifeboard-left"
const EVERY = 60000

// Everything the screens show. It mirrors the copy on this device, so screens
// react to any change in it, wherever it came from.
class Lifeboard {
  days = $state.raw<LogDay[]>([])
  coffees = $state.raw<Coffee[]>([])
  brews = $state.raw<Brew[]>([])
  projects = $state.raw<Project[]>([])
  tasks = $state.raw<ProjectTask[]>([])
  events = $state.raw<Appointment[]>([])
  channels = $state.raw<Channel[]>([])
  messages = $state.raw<Message[]>([])
  commands = $state.raw<Command[]>([])
  copy = $state.raw<Copy>()
  today = $state(isoDate(new Date()))
  now = $state(Date.now())
  offline = $state(false)
  syncing = $state(false)
  images = $state.raw<Progress>()
  left = $state(localStorage.getItem(LEFT) !== null)

  daysByDate = $derived(new Map(this.days.map((day) => [ day.date, day ])))
  coffeesById = $derived(new Map(this.coffees.map((coffee) => [ coffee.id, coffee ])))
  workouts = $derived(workouts(this.days))
  // Notes about a coffee open its page here instead of Obsidian.
  coffeesByNote = $derived(new Map(this.coffees.map((coffee) => [ coffee.note, coffee ])))
  messagesByChannel = $derived(Map.groupBy(this.messages, (message) => message.channel_id))
  brewsByCoffee = $derived(Map.groupBy(this.brews, (brew) => brew.coffee_id))

  #running: Promise<void> | undefined
  // Set while an update only waits for news, and can be given up.
  #waiting: AbortController | undefined
  #followers = 0
  #following = false
  #keepingImages: Promise<void> | undefined
  #imagesOf: string | undefined
  #newVersion = false

  // Resolves once the copy on the device is in memory, without the network.
  async start(): Promise<void> {
    // Finishes a removal that was interrupted, for example by closing the app.
    if (this.left) await this.#clear()

    // Separate queries, so checking for news doesn't load years of log again.
    const loaded = Promise.all([
      this.#watch(() => db.transaction("r", db.days, db.entries, () =>
        Promise.all([ db.days.toArray(), db.entries.toArray() ])), ([ days, entries ]) => {
        this.days = assemble(days, entries)
        this.#startKeepingImages()
      }),
      this.#watch(() => db.transaction("r", db.coffees, db.brews, () =>
        Promise.all([ db.coffees.toArray(), db.brews.toArray() ])), ([ coffees, brews ]) => {
        this.coffees = coffees
        this.brews = brews.sort(inOrder)
      }),
      this.#watch(() => db.transaction("r", db.projects, db.tasks, () =>
        Promise.all([ db.projects.toArray(), db.tasks.toArray() ])), ([ projects, tasks ]) => {
        this.projects = projects.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
        this.tasks = withProjects(tasks, projects)
      }),
      this.#watch(() => db.transaction("r", db.calendars, db.events, db.event_edits, () =>
        Promise.all([ db.events.toArray(), db.calendars.toArray(), db.event_edits.toArray() ])), ([ events, calendars, edits ]) => {
        this.events = withEdits(events, calendars, edits)
      }),
      this.#watch(() => db.transaction("r", db.channels, db.messages, () =>
        Promise.all([ db.channels.toArray(), db.messages.toArray() ])), ([ channels, messages ]) => {
        doing.follow(channels)
        this.channels = channels.sort((a, b) => a.position - b.position)
        this.messages = messages
      }),
      this.#watch(() => db.commands.toArray(), (commands) => { this.commands = commands }),
      this.#watch(() => db.state.get("copy"), (copy) => { this.copy = copy })
    ])

    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.#wake() })
    window.addEventListener("online", () => this.refresh())
    window.addEventListener("storage", ({ key }) => {
      // Another tab removed the data or brought it back.
      if (key === LEFT) this.left = localStorage.getItem(LEFT) !== null
    })
    setInterval(() => { if (!document.hidden) this.#wake() }, EVERY)
    this.#keepApplication()
    this.refresh()
    await loaded
  }

  #watch<T>(query: () => Promise<T>, show: (result: T) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      liveQuery(query).subscribe({ next: (result) => { show(result); resolve() }, error: reject })
    })
  }

  async refresh(): Promise<void> {
    if (this.left) return
    if (this.#waiting) {
      this.#waiting.abort()
      await this.#running
    }
    return this.#running ??= this.#sync().finally(() => { this.#running = undefined })
  }

  // Shows news as they happen, while something needs them. Returns how to stop.
  follow(): () => void {
    this.#followers += 1
    if (!this.#following) this.#follow()
    return () => {
      this.#followers -= 1
      if (!this.#followers) this.#waiting?.abort()
    }
  }

  // One at a time, even when a screen gives its place to another.
  async #follow() {
    this.#following = true
    while (this.#followers) {
      // Whoever was waiting for the last update goes first.
      await new Promise((resolve) => setTimeout(resolve))
      if (document.hidden || this.left || this.offline || !this.copy?.complete) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        // Tries again by itself, because a conversation is waiting.
        if (this.offline && !document.hidden) await this.refresh()
        continue
      }
      if (this.#running) {
        await this.#running
        continue
      }
      this.#waiting = new AbortController()
      await (this.#running = this.#sync(this.#waiting.signal).finally(() => {
        this.#running = undefined
        this.#waiting = undefined
      }))
    }
    this.#following = false
  }

  // Asks the server for a change and brings the result to this device. Throws
  // when it isn't made: see api.ts.
  async change<T = unknown>(method: Method, path: string, body?: unknown): Promise<T> {
    try {
      const answer = await send<T>(method, path, body)
      // An update that was already running may have missed it.
      await this.#running
      await this.refresh()
      return answer
    } catch (error) {
      if (error instanceof Unreachable) this.offline = true
      throw error
    }
  }

  // Removes everything from this device and stays out until asked to return.
  // The copy is only undefined, and reported as removed, once it is gone.
  async leave(): Promise<void> {
    localStorage.setItem(LEFT, "")
    this.left = true
    await this.#running
    await this.#keepingImages
    await this.#clear()
  }

  async #clear() {
    // Without waiting, because it needs the network and the rest doesn't.
    notifications.turnOff().catch(() => {})
    await globalThis.caches?.delete(IMAGES)
    this.#imagesOf = undefined
    this.images = undefined
    await clearDatabase(db)
  }

  async comeBack(): Promise<void> {
    localStorage.removeItem(LEFT)
    this.left = false
    await this.refresh()
  }

  async #sync(waiting?: AbortSignal) {
    this.syncing = true
    try {
      await sync(db, undefined, waiting)
      this.offline = false
      navigator.storage?.persist?.()
      // The data was removed, here or in another tab, during this update.
      if (localStorage.getItem(LEFT) !== null) await this.#clear()
    } catch (error) {
      if (waiting?.aborted) return
      if (error instanceof Outdated) await this.#update()
      else this.offline = true
    } finally {
      this.syncing = false
    }
    this.#startKeepingImages()
  }

  // Goes on after the text is ready. Whatever is missing is tried again on
  // the next update.
  #startKeepingImages() {
    this.#keepingImages ??= this.#keepImages().finally(() => { this.#keepingImages = undefined })
  }

  async #keepImages() {
    const left = () => localStorage.getItem(LEFT) !== null
    if (!globalThis.caches || left()) return

    const { copy, days, messages } = await db.transaction("r", db.state, db.days, db.entries, db.messages, async () => ({
      copy: await db.state.get("copy"), days: assemble(await db.days.toArray(), await db.entries.toArray()), messages: await db.messages.toArray()
    }))
    // Half of the text would make the images of the other half look unused.
    if (!copy?.complete) return
    const version = `${copy.epoch} ${copy.cursor}`
    if (this.#imagesOf === version) return

    await keepImages([ ...photoDigests(messages), ...digests(days) ], await caches.open(IMAGES), (progress) => { this.images = progress }, left).catch(() => {})
    if (left()) await caches.delete(IMAGES)
    else if (this.images?.kept === this.images?.total) this.#imagesOf = version
  }

  #wake() {
    // A new version waits for the next time Lifeboard is opened, so the screen
    // never changes while it is being read, and nothing he recorded is lost.
    if (this.#newVersion && !holding()) return location.reload()
    this.today = isoDate(new Date())
    this.now = Date.now()
    this.refresh()
  }

  async #keepApplication() {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return

    const updating = navigator.serviceWorker.controller !== null
    navigator.serviceWorker.addEventListener("controllerchange", () => { this.#newVersion ||= updating })
    // From a tap on a notification. The screen may already be giving its place to
    // a new version, which then has to open there.
    navigator.serviceWorker.addEventListener("message", ({ data }) => {
      if (this.#newVersion && !holding()) location.assign(data.open)
      else router.go(data.open)
    })
    await navigator.serviceWorker.register("/sw.js").catch(() => {})
    if (notifications.on) await notifications.load().catch(() => {})
  }

  async #update() {
    const registration = await navigator.serviceWorker?.getRegistration()
    await registration?.update().catch(() => {})
  }
}

export const lifeboard = new Lifeboard()
