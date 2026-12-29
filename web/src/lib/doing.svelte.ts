import { untrack } from "svelte"
import { SvelteMap } from "svelte/reactivity"
import type { Channel } from "./db"
import { PHRASES } from "./phrases"

// In ms.
const EVERY = 10_000
const LONG = 30_000
// How many of the general ones are a mischief.
const MISCHIEF = 0.05

export type Category = Exclude<keyof typeof PHRASES, "mischief">

// What the server says of what the assistant is doing, and for how long it works, in ms.
export function categoryOf(doing: Channel["doing"], lasted: number): Category {
  if (doing === "retrying") return doing
  if (lasted >= LONG) return "long"
  return doing ?? "general"
}

export function draw(category: Category, last?: string): string {
  const group = PHRASES[category === "general" && Math.random() < MISCHIEF ? "mischief" : category]
  const others = group.filter((phrase) => phrase !== last)
  return others[Math.floor(Math.random() * others.length)] ?? group[0]!
}

// One turn of the assistant in one conversation, since this device knows of it.
class Turn {
  phrase = $state("")
  #doing: Channel["doing"]
  #started = Date.now()
  #drawn = 0
  #category: Category | undefined
  #places = 0
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor(doing: Channel["doing"]) {
    this.#doing = doing
    this.#look()
  }

  tell(doing: Channel["doing"]) {
    if (doing === this.#doing) return
    this.#doing = doing
    if (this.#places) this.#change()
  }

  // It only changes while it is on the screen, in one place or more. Returns how to stop.
  show(): () => void {
    this.#places += 1
    if (this.#places === 1) this.#change()
    return () => {
      this.#places -= 1
      if (!this.#places) this.stop()
    }
  }

  stop() { clearTimeout(this.#timer) }

  #change() {
    this.stop()
    this.#look()
    const now = Date.now()
    const next = this.#drawn + EVERY
    const long = this.#started + LONG
    this.#timer = setTimeout(() => this.#change(), (now < long ? Math.min(next, long) : next) - now)
  }

  #look() {
    const now = Date.now()
    const category = categoryOf(this.#doing, now - this.#started)
    if (category === this.#category && now - this.#drawn < EVERY) return
    this.phrase = draw(category, this.phrase)
    this.#category = category
    this.#drawn = now
  }
}

// What the assistant is doing in each conversation. The same one can be in two places of
// the screen, and the phrase is the same there.
export class Doing {
  #turns = new SvelteMap<number, Turn>()

  // With all the channels, each time they change.
  follow(channels: Pick<Channel, "id" | "working" | "doing">[]) {
    const working = new Map(channels.filter(({ working }) => working).map(({ id, doing }) => [ id, doing ]))
    for (const [ id, turn ] of this.#turns) {
      if (working.has(id)) continue
      turn.stop()
      this.#turns.delete(id)
    }
    for (const [ id, doing ] of working) {
      const turn = this.#turns.get(id)
      if (turn) turn.tell(doing)
      else this.#turns.set(id, new Turn(doing))
    }
  }

  phrase(id: number): string { return this.#turns.get(id)?.phrase ?? "" }

  show(id: number): (() => void) | undefined {
    const turn = this.#turns.get(id)
    return untrack(() => turn?.show())
  }
}

export const doing = new Doing()
