import { monthOf, type Day } from "./calendar"
import type { Place } from "./calendar-view"
import { daysBefore, monthsAfter } from "./dates"
import { beside } from "./wide"

// The days, from the first known to the last one, and the ones that the list already has.
export interface Drawn {
  readonly all: Day[]
  readonly days: Day[]
  complete(): void
}

export interface Parts {
  header: HTMLElement
  weeks: HTMLElement // One element for each week.
  legend: HTMLElement // Below the weeks. What it has as padding stays below the last one.
  list: HTMLElement // One element for each day.
  end: HTMLElement // After the last day.
}

// A busy phone can take this long to tell that the list is still moving.
const LATE = 600
const tellsTheEnd = "onscrollend" in window
const NEAR = 10 // Days that are gone through, and not jumped over.
const still = matchMedia("(prefers-reduced-motion: reduce)")
const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value))

// Moves the month and the list of days together. The month folds by the same px that the
// list goes up, so the edge of one stays on the other and the day at the top doesn't
// change. Everything else that folds it scrolls the list by as much, for the same reason.
export class CalendarScroll {
  day = $state("") // The one at the top of the list.
  closed = $state(0) // How much of the month is folded, in px, from 0 to range.
  range = $state(0)
  row = $state(0)
  space = $state(0) // What the legend takes from the folded month.
  slides = $state(false) // The weeks go to the next one by themselves, and not with the list.

  #parts: Parts
  #drawn: Drawn
  #keep: (place: Place) => void
  #tops: number[] = []
  #line = 0 // Where the list begins with the month open.
  #end = 0
  // The last position that was handled. The page can be further by now, and what is counted
  // from there would be lost.
  #y = 0
  #offset = 0
  #locked = false // What moves the page isn't him.
  #touching = false
  #moved = 0
  #moving = false // By his finger or by itself, until the browser says that it ended.
  #folding = 0
  #arriving: ReturnType<typeof setTimeout> | undefined
  #resting: ReturnType<typeof setTimeout> | undefined
  #drag: { x: number, y: number, at: number, closed: number, base: number, way?: "fold" | "side" } | undefined
  #dragged = 0

  constructor(parts: Parts, drawn: Drawn, keep: (place: Place) => void) {
    this.#parts = parts
    this.#drawn = drawn
    this.#keep = keep
  }

  get folded() { return this.closed > this.range / 2 }
  get moving() {
    return this.#touching || this.#locked || Boolean(this.#drag) || performance.now() - this.#moved < (this.#moving ? LATE : 200) || (this.closed > 0 && this.closed < this.range)
  }

  // Returns how to stop.
  start(place: Place): () => void {
    this.day = place.day
    this.#place(place.offset, place.folded)

    const stop = new AbortController()
    const on = { signal: stop.signal, passive: true }
    addEventListener("scroll", () => this.#scrolled(), on)
    addEventListener("scrollend", () => { this.#moving = false; this.#rest() }, on)
    addEventListener("wheel", () => this.#release(), on)
    addEventListener("touchstart", ({ target }) => {
      this.#touching = true
      if (!this.#parts.header.contains(target as Node)) this.#release()
    }, on)
    for (const name of [ "touchend", "touchcancel" ] as const) addEventListener(name, () => { this.#touching = false; this.#rest() }, on)
    // An iPhone changes the height of the window just after the app opens.
    addEventListener("resize", () => this.stay(), on)
    // Fonts that arrive, and a notice that comes or goes.
    const sizes = new ResizeObserver(() => this.stay())
    sizes.observe(this.#parts.list)
    sizes.observe(this.#parts.header)
    return () => {
      stop.abort()
      sizes.disconnect()
      this.#halt()
      clearTimeout(this.#resting)
    }
  }

  // After something changed its size, or the days changed.
  stay() {
    if (this.#drag?.way) return this.#measure()
    this.#place(this.#offset, this.folded)
  }

  goTo(day: string, smooth = this.#near(day)) {
    if (day < this.#days[0]!.date || day > this.#days.at(-1)!.date) this.#drawn.complete()
    this.#halt()
    this.#locked = true
    const at = this.#at(day)
    this.slides = true
    this.day = this.#days[at]!.date
    this.#offset = 0
    this.#remember()
    // Whole, or the line of the day before would still show.
    const top = Math.ceil(this.#tops[at]! - this.#line + this.closed)
    if (!smooth || still.matches) {
      if (!still.matches) this.#parts.list.animate([ { opacity: .2 }, { opacity: 1 } ], 180)
      return this.#jump(top)
    }
    scrollTo({ top, behavior: "smooth" })
    // Until it arrives, or stops on the way. How long it takes depends on the browser.
    let [ last, stopped ] = [ NaN, 0 ]
    const check = () => {
      stopped = scrollY === last ? stopped + 1 : 0
      last = scrollY
      if (Math.abs(scrollY - top) >= 2 && stopped < 5) this.#arriving = setTimeout(check, 60)
      else this.#unlock()
    }
    this.#arriving = setTimeout(check, 60)
  }

  // A month, or a week when it is folded.
  turn(way: 1 | -1, today: string) {
    const [ first, last ] = [ this.#drawn.all[0]!.date, this.#drawn.all.at(-1)!.date ]
    if (this.range && this.folded) {
      const day = daysBefore(this.day, -7 * way)
      return this.goTo(day < first ? first : day > last ? last : day)
    }
    const month = monthsAfter(monthOf(this.day), way)
    if (month >= monthOf(first) && month <= monthOf(last)) this.goTo(month === monthOf(today) ? today : `${month}-01`, false)
  }

  // Today, with the month open.
  reset(today: string) {
    if (!this.#near(today)) this.closed = 0
    this.goTo(today, false)
    if (this.closed) this.fold(false)
  }

  fold(folded: boolean, ms = 240) {
    if (!this.range) return
    this.#halt()
    const [ from, to, base, start ] = [ this.closed, folded ? this.range : 0, this.#y, performance.now() ]
    const step = (now: number) => {
      const part = still.matches ? 1 : between(0, (now - start) / ms, 1)
      this.#foldBy(part === 1 ? to : from + (to - from) * (1 - (1 - part) ** 3), base - from)
      if (part < 1) this.#folding = requestAnimationFrame(step)
      else this.#unlock()
    }
    this.#locked = true
    this.#folding = requestAnimationFrame(step)
  }

  // On the month: up closes it, down opens it, and sideways turns it.
  grab = (event: PointerEvent) => {
    if (event.button) return
    this.#halt()
    this.#drag = { x: event.clientX, y: event.clientY, at: performance.now(), closed: this.closed, base: this.#y }
  }

  drag = (event: PointerEvent) => {
    const drag = this.#drag
    if (!drag) return
    const [ x, y ] = [ event.clientX - drag.x, event.clientY - drag.y ]
    if (!drag.way && Math.hypot(x, y) > 8) {
      drag.way = Math.abs(x) > Math.abs(y) ? "side" : "fold"
      ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    }
    if (drag.way !== "fold" || !this.range) return
    this.#locked = true
    this.#foldBy(between(0, drag.closed - y, this.range), drag.base - drag.closed)
  }

  // Tells which way it was turned, if it was.
  drop = (event: PointerEvent, today: string) => {
    const drag = this.#drag
    this.#drag = undefined
    if (!drag?.way) return this.#rest()
    this.#dragged = performance.now()
    const [ x, y ] = [ event.clientX - drag.x, event.clientY - drag.y ]
    const cancelled = event.type === "pointercancel"
    if (drag.way === "side") {
      if (!cancelled && Math.abs(x) > 40) this.turn(x < 0 ? 1 : -1, today)
      return
    }
    const fast = Math.abs(y) / (performance.now() - drag.at) > .4
    this.fold(cancelled ? drag.closed > this.range / 2 : fast ? y < 0 : this.folded, 200)
  }

  // The click that comes with the end of a drag isn't a tap on a day.
  get justDragged() { return performance.now() - this.#dragged < 80 }

  #measure() {
    const { weeks, legend, list, end } = this.#parts
    const page = document.documentElement
    this.#tops = Array.from(list.children, (day) => day.getBoundingClientRect().top + scrollY)
    this.#line = this.#tops[0]!
    this.row = weeks.firstElementChild!.getBoundingClientRect().height
    this.space = beside.current ? 0 : legend.offsetHeight - parseFloat(getComputedStyle(legend).paddingBottom)
    this.range = beside.current ? 0 : 5 * this.row + this.space
    // Only as much room as the last day needs to get to the top.
    const { top, bottom } = end.getBoundingClientRect()
    const below = page.scrollHeight - scrollY - bottom
    end.style.minHeight = `${Math.max(0, innerHeight - this.#line + this.range - (top + scrollY - this.#tops.at(-1)!) - below)}px`
    this.#end = page.scrollHeight - innerHeight
  }

  #place(offset: number, folded: boolean) {
    this.#halt()
    this.#measure()
    this.slides = false
    this.closed = folded ? this.range : 0
    const at = this.#at(this.day)
    this.day = this.#days[at]!.date
    // The day can be shorter than it was, and it is still the one he reads.
    const height = (this.#tops[at + 1] ?? Infinity) - this.#tops[at]!
    this.#offset = offset < height ? offset : Math.max(0, height - 30)
    this.#jump(Math.ceil(this.#tops[at]! + this.#offset - this.#line + this.closed))
  }

  #jump(top: number) {
    // Setting it, even to the same place, stops the list when it is still moving by itself.
    if (Math.abs(scrollY - top) >= 1) scrollTo({ top, behavior: "instant" })
    this.#unlock()
  }

  #foldBy(closed: number, open: number) {
    this.slides = false
    this.closed = closed
    scrollTo({ top: open + closed, behavior: "instant" })
    this.#y = scrollY
  }

  #scrolled() {
    this.#moved = performance.now()
    this.#moving = tellsTheEnd
    if (this.#locked) { this.#y = scrollY; return }
    // Where it was put, rounded by the browser. Counting it would add up, a little each time.
    if (scrollY === this.#y) return
    const y = between(0, scrollY, this.#end)
    const moved = y - this.#y
    this.#y = y
    // Going back doesn't open it, because above today is yesterday. Only the beginning does.
    const beginning = this.#days[0] === this.#drawn.all[0]
    const closed = Math.min(this.range, beginning ? y : Infinity, this.closed + Math.max(0, moved))
    const top = y + this.#line - closed
    const at = this.#dayAt(top)
    const day = this.#days[at]!.date
    if (day !== this.day || closed !== this.closed) this.slides = closed === this.closed
    this.day = day
    this.closed = closed
    this.#offset = Math.max(0, top - this.#tops[at]!)
    this.#remember()
    this.#rest()
  }

  // Never half folded. Only once the list stopped, because folding would stop it.
  #rest() {
    clearTimeout(this.#resting)
    this.#resting = setTimeout(() => {
      if (!this.#touching && !this.#locked && !this.#drag && this.closed > 0 && this.closed < this.range) this.fold(this.closed > this.range * .35, 180)
    }, this.#moving ? LATE : 140)
  }

  #release() { if (this.#locked) { this.#halt(); this.#locked = false } }

  #unlock() {
    this.#y = scrollY
    this.#locked = false
    this.#remember()
  }

  #halt() {
    cancelAnimationFrame(this.#folding)
    clearTimeout(this.#arriving)
  }

  #remember() { this.#keep({ day: this.day, offset: this.#offset, folded: this.folded }) }

  get #days() { return this.#drawn.days }

  // A day that isn't known anymore gives its place to the nearest one.
  #at(day: string): number {
    const at = this.#days.findIndex(({ date }) => date >= day)
    return at === -1 ? this.#days.length - 1 : at
  }

  #near(day: string) { return day >= daysBefore(this.day, NEAR) && day <= daysBefore(this.day, -NEAR) }

  #dayAt(top: number): number {
    let [ low, high ] = [ 0, this.#tops.length - 1 ]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (this.#tops[middle]! <= top + 1) low = middle
      else high = middle - 1
    }
    return low
  }
}
