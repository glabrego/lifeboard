import { flushSync } from "svelte"

export type Route =
  | { screen: "home" | "coffees" | "workouts" | "tasks" | "device" | "missing" }
  | { screen: "coffee" | "workout", id: number }
  | { screen: "day", date: string }

export function match(path: string): Route {
  if (path === "/") return { screen: "home" }
  if (path === "/cafes") return { screen: "coffees" }
  if (path === "/treinos") return { screen: "workouts" }
  if (path === "/tarefas") return { screen: "tasks" }
  if (path === "/aparelho") return { screen: "device" }
  const day = path.match(/^\/dias\/(\d{4}-\d\d-\d\d)$/)
  if (day) return { screen: "day", date: day[1]! }
  const item = path.match(/^\/(cafes|treinos)\/(\d+)$/)
  return item ? { screen: item[1] === "cafes" ? "coffee" : "workout", id: Number(item[2]) } : { screen: "missing" }
}

// Which way the screen moves: into something, or a later day, comes from the
// right. Unrelated screens only fade.
export function direction(from: string, to: string): "in" | "out" | "across" {
  const [ a, b ] = [ from, to ].map((path) => path === "/" ? "today" : match(path).screen === "day" ? path : "")
  if (a && b) return b > a ? "in" : "out" // "today" sorts after any date.
  if (from !== "/" && to.startsWith(`${from}/`)) return "in"
  if (to !== "/" && from.startsWith(`${to}/`)) return "out"
  return "across"
}

class Router {
  path = $state(location.pathname)
  route = $derived(match(this.path))

  #scroll = new Map<string, number>()
  #entry = ""

  start() {
    history.scrollRestoration = "manual"
    this.#entry = history.state?.entry ?? this.#newEntry("replaceState", location.pathname)

    window.addEventListener("popstate", (event) => {
      this.#scroll.set(this.#entry, scrollY)
      this.#entry = event.state?.entry ?? ""
      // Swiping back on an iPhone already animates the change.
      this.#show(location.pathname, this.#scroll.get(this.#entry) ?? 0, !event.hasUAVisualTransition)
    })
    document.addEventListener("click", (event) => this.#follow(event))
  }

  go(path: string) {
    if (path === this.path) return scrollTo({ top: 0, behavior: "smooth" })
    this.#scroll.set(this.#entry, scrollY)
    this.#entry = this.#newEntry("pushState", path)
    this.#show(path, 0, true)
  }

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
    this.go(link.pathname)
  }

  #show(path: string, top: number, animated: boolean) {
    const change = () => {
      flushSync(() => { this.path = path })
      scrollTo({ top, behavior: "instant" })
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    if (!animated || still || !document.startViewTransition) return change()

    document.documentElement.dataset.move = direction(this.path, path)
    // Rejects when the animation is skipped, for example because another one
    // started. The screen has changed anyway.
    document.startViewTransition(change).ready.catch(() => {})
  }
}

export const router = new Router()
