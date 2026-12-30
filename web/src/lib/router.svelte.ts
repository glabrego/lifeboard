import { flushSync } from "svelte"
import { beside, wide } from "./wide"

export type Route =
  | { screen: "home" | "coffees" | "workouts" | "tasks" | "projects" | "calendar" | "search" | "device" | "conversations" | "new-conversation" | "missing" }
  | { screen: "coffee" | "workout" | "event" | "conversation" | "project", id: number }
  | { screen: "day", date: string }

export function match(path: string): Route {
  if (path === "/") return { screen: "home" }
  if (path === "/cafes") return { screen: "coffees" }
  if (path === "/treinos") return { screen: "workouts" }
  if (path === "/tarefas") return { screen: "tasks" }
  if (path === "/tarefas/projetos") return { screen: "projects" }
  if (path === "/calendario") return { screen: "calendar" }
  if (path === "/conversas") return { screen: "conversations" }
  if (path === "/conversas/nova") return { screen: "new-conversation" }
  if (path === "/busca") return { screen: "search" }
  if (path === "/aparelho") return { screen: "device" }
  const day = path.match(/^\/dias\/(\d{4}-\d\d-\d\d)$/)
  if (day) return { screen: "day", date: day[1]! }
  const event = path.match(/^\/compromissos\/(\d+)$/)
  if (event) return { screen: "event", id: Number(event[1]) }
  const project = path.match(/^\/tarefas\/projetos\/(\d+)$/)
  if (project) return { screen: "project", id: Number(project[1]) }
  const item = path.match(/^\/(cafes|treinos|conversas)\/(\d+)$/)
  return item ? { screen: ({ cafes: "coffee", treinos: "workout", conversas: "conversation" } as const)[item[1] as "cafes" | "treinos" | "conversas"], id: Number(item[2]) } : { screen: "missing" }
}

const inHome = (path: string) => [ "coffees", "coffee", "workouts", "workout" ].includes(match(path).screen)
const inConversations = (path: string) => [ "conversations", "conversation", "new-conversation" ].includes(match(path).screen)
const inTasks = (path: string) => path.startsWith("/tarefas")

// Which way the screen moves: into something, or a later day, comes from the
// right. Unrelated screens only fade.
export function direction(from: string, to: string): "in" | "out" | "across" {
  const [ a, b ] = [ from, to ].map((path) => path === "/" ? "today" : match(path).screen === "day" ? path : "")
  if (a && b) return b > a ? "in" : "out" // "today" sorts after any date.
  // Events are listed in the calendar.
  if (from === "/calendario" && match(to).screen === "event") return "in"
  if (to === "/calendario" && match(from).screen === "event") return "out"
  // Coffees and workouts are opened from the charts of the home.
  if (from === "/" && inHome(to)) return "in"
  if (to === "/" && inHome(from)) return "out"
  if (from !== "/" && to.startsWith(`${from}/`)) return "in"
  if (to !== "/" && from.startsWith(`${to}/`)) return "out"
  return "across"
}

class Router {
  path = $state(location.pathname)
  route = $derived(match(this.path))

  #scroll = new Map<string, number>()
  #entry = ""
  #uncovered: (() => void) | undefined
  #again: (() => void) | undefined

  // Identifies this visit to a screen, also after going back to it.
  get entry() { return this.#entry }

  start() {
    history.scrollRestoration = "manual"
    this.#entry = history.state?.entry ?? this.#newEntry("replaceState", location.pathname)

    window.addEventListener("popstate", (event) => {
      // Only something over the screen was closed: see cover.
      if (event.state?.entry === this.#entry) return this.#uncover()
      this.#scroll.set(this.#entry, scrollY)
      this.#entry = event.state?.entry ?? ""
      // Swiping back on an iPhone already animates the change.
      this.#show(location.pathname, () => this.#top(this.#scroll.get(this.#entry) ?? 0), !event.hasUAVisualTransition)
    })
    document.addEventListener("click", (event) => this.#follow(event))
  }

  // The hash is an element to show in the new screen.
  go(path: string, hash = "") {
    if (path === this.path) return this.#again ? this.#again() : scrollTo({ top: 0, behavior: "smooth" })
    this.#scroll.set(this.#entry, scrollY)
    this.#entry = this.#newEntry("pushState", path + hash)
    // An iPhone only opens the keyboard for a field focused while it handles
    // the tap, and an animated change happens after that.
    this.#show(path, () => this.reveal(hash), path !== "/busca")
  }

  // For a screen that chooses where it opens, because it doesn't start at the top. It
  // says what to do when its own tab is tapped. Returns how to stop.
  placesItself(again: () => void): () => void {
    this.#again = again
    return () => { this.#again = undefined }
  }

  // For what takes the whole screen for a moment, such as a photo: going back
  // closes it, and doesn't leave the screen.
  cover(close: () => void) {
    this.#uncovered = close
    history.pushState({ entry: this.#entry }, "")
  }

  uncover() {
    if (!this.#uncovered) return
    this.#uncover()
    history.back()
  }

  #uncover() {
    const close = this.#uncovered
    this.#uncovered = undefined
    close?.()
  }

  // Goes to an element and marks it for a moment, or to the top without one.
  reveal(hash: string) {
    const element = hash && document.getElementById(hash.slice(1))
    if (!element) return this.#top(0)
    element.scrollIntoView({ block: "start", behavior: "instant" })
    element.classList.add("revealed")
  }

  #top(top: number) { if (!this.#again) scrollTo({ top, behavior: "instant" }) }

  #newEntry(method: "pushState" | "replaceState", path: string) {
    const entry = crypto.randomUUID()
    history[method]({ entry }, "", path)
    return entry
  }

  #follow(event: MouseEvent) {
    const link = (event.target as Element).closest?.("a")
    if (!link || link.origin !== location.origin || link.target || event.defaultPrevented) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    this.go(link.pathname, link.hash)
  }

  #show(path: string, place: () => void, animated: boolean) {
    const change = () => {
      flushSync(() => { this.path = path })
      place()
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    // A project opens beside the tasks, which stay where they are.
    if (beside.current && inTasks(this.path) && inTasks(path)) return flushSync(() => { this.path = path })
    // Beside the list only the conversation changes, and the list doesn't move.
    const talking = wide.current && inConversations(this.path) && inConversations(path)
    if (!animated || still || talking || !document.startViewTransition) return change()

    document.documentElement.dataset.move = direction(this.path, path)
    // Rejects when the animation is skipped, for example because another one
    // started. The screen has changed anyway.
    document.startViewTransition(change).ready.catch(() => {})
  }
}

export const router = new Router()
