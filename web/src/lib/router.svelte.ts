import { flushSync } from "svelte"

export type Route =
  | { screen: "home" | "coffees" | "device" | "missing" }
  | { screen: "coffee", id: number }

export function match(path: string): Route {
  if (path === "/") return { screen: "home" }
  if (path === "/cafes") return { screen: "coffees" }
  if (path === "/aparelho") return { screen: "device" }
  const coffee = path.match(/^\/cafes\/(\d+)$/)
  return coffee ? { screen: "coffee", id: Number(coffee[1]) } : { screen: "missing" }
}

const depth = (path: string) => path.split("/").filter(Boolean).length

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

    const deeper = depth(path) - depth(this.path)
    const inside = path.startsWith(`${this.path}/`) || this.path.startsWith(`${path}/`)
    document.documentElement.dataset.move = inside && this.path !== "/" && path !== "/" ? (deeper > 0 ? "in" : "out") : "across"
    // Rejects when the animation is skipped, for example because another one
    // started. The screen has changed anyway.
    document.startViewTransition(change).ready.catch(() => {})
  }
}

export const router = new Router()
