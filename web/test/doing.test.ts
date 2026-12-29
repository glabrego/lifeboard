import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { Channel } from "../src/lib/db"
import { categoryOf, Doing, draw } from "../src/lib/doing.svelte"
import { PHRASES } from "../src/lib/phrases"

const ONE = 1
const OTHER = 2
const working = (...ids: number[]) => [ ONE, OTHER ].map((id) => ({ id, working: ids.includes(id), doing: null }))
const busy = (doing: Channel["doing"]) => [ { id: ONE, working: true, doing } ]
const general = [ ...PHRASES.general, ...PHRASES.mischief ]

let doing: Doing

beforeEach(() => {
  vi.useFakeTimers()
  doing = new Doing()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test("the category is what matters most of what is known", () => {
  expect(categoryOf(null, 0)).toBe("general")
  expect(categoryOf(null, 29_999)).toBe("general")
  expect(categoryOf(null, 30_000)).toBe("long")
  expect(categoryOf("searching", 0)).toBe("searching")
  expect(categoryOf("searching", 30_000)).toBe("long")
  expect(categoryOf("retrying", 0)).toBe("retrying")
  expect(categoryOf("retrying", 30_000)).toBe("retrying")
})

test("never draws the last one again", () => {
  for (const category of [ "general", "searching", "long", "retrying" ] as const) {
    let last = draw(category)
    for (let time = 0; time < 500; time++) {
      const next = draw(category, last)
      expect(next).not.toBe(last)
      expect(category === "general" ? general : PHRASES[category]).toContain(next)
      last = next
    }
  }
})

test("a general one is a mischief 5 times in 100", () => {
  const random = vi.spyOn(Math, "random")
  random.mockReturnValueOnce(0.049).mockReturnValueOnce(0)
  expect(PHRASES.mischief).toContain(draw("general"))
  random.mockReturnValueOnce(0.05).mockReturnValueOnce(0)
  expect(PHRASES.general).toContain(draw("general"))
  random.mockReturnValue(0)
  expect(PHRASES.long).toContain(draw("long"))
})

test("changes every 10 seconds, and to the long ones after 30", () => {
  doing.follow(working(ONE))
  const seen = [ doing.phrase(ONE) ]
  doing.show(ONE)
  // Showing it isn't a reason to change.
  expect(doing.phrase(ONE)).toBe(seen[0])
  for (let time = 1; time <= 6; time++) {
    vi.advanceTimersByTime(9_999)
    expect(doing.phrase(ONE)).toBe(seen.at(-1))
    vi.advanceTimersByTime(1)
    expect(doing.phrase(ONE)).not.toBe(seen.at(-1))
    seen.push(doing.phrase(ONE))
  }
  for (const phrase of seen.slice(0, 3)) expect(general).toContain(phrase)
  for (const phrase of seen.slice(3)) expect(PHRASES.long).toContain(phrase)
})

test("the long ones come at 30 seconds, wherever the others are", () => {
  doing.follow(working(ONE))
  vi.advanceTimersByTime(13_000)
  doing.show(ONE)
  vi.advanceTimersByTime(16_999)
  expect(general).toContain(doing.phrase(ONE))
  vi.advanceTimersByTime(1)
  expect(PHRASES.long).toContain(doing.phrase(ONE))
})

test("changes at once with what the assistant does, and then every 10 seconds", () => {
  doing.follow(busy(null))
  doing.show(ONE)
  vi.advanceTimersByTime(4_000)
  doing.follow(busy("searching"))
  const first = doing.phrase(ONE)
  expect(PHRASES.searching).toContain(first)
  doing.follow(busy("searching"))
  vi.advanceTimersByTime(9_999)
  expect(doing.phrase(ONE)).toBe(first)
  vi.advanceTimersByTime(1)
  expect(PHRASES.searching.filter((phrase) => phrase !== first)).toContain(doing.phrase(ONE))
  doing.follow(busy(null))
  expect(general).toContain(doing.phrase(ONE))

  // After 30 seconds only a mistake matters more.
  vi.advanceTimersByTime(20_000)
  expect(PHRASES.long).toContain(doing.phrase(ONE))
  const long = doing.phrase(ONE)
  doing.follow(busy("searching"))
  expect(doing.phrase(ONE)).toBe(long)
  doing.follow(busy("retrying"))
  const mistake = doing.phrase(ONE)
  expect(PHRASES.retrying).toContain(mistake)
  vi.advanceTimersByTime(9_999)
  expect(doing.phrase(ONE)).toBe(mistake)
  expect(vi.getTimerCount()).toBe(1)
  doing.follow(busy(null))
  expect(PHRASES.long).toContain(doing.phrase(ONE))
  expect(vi.getTimerCount()).toBe(1)
})

test("what it does while nobody looks shows later, without a timer", () => {
  doing.follow(busy(null))
  doing.follow(busy("searching"))
  expect(vi.getTimerCount()).toBe(0)
  doing.show(ONE)
  expect(PHRASES.searching).toContain(doing.phrase(ONE))
})

test("news about the channels don't change it", () => {
  doing.follow(working(ONE))
  doing.show(ONE)
  vi.advanceTimersByTime(4_000)
  const phrase = doing.phrase(ONE)
  for (let time = 0; time < 50; time++) doing.follow(working(ONE))
  expect(doing.phrase(ONE)).toBe(phrase)
  expect(vi.getTimerCount()).toBe(1)
})

test("each conversation has its own phrase and time", () => {
  doing.follow(working(ONE))
  doing.show(ONE)
  vi.advanceTimersByTime(25_000)
  doing.follow(working(ONE, OTHER))
  doing.show(OTHER)
  expect(vi.getTimerCount()).toBe(2)

  const other = doing.phrase(OTHER)
  vi.advanceTimersByTime(5_000)
  expect(PHRASES.long).toContain(doing.phrase(ONE))
  expect(doing.phrase(OTHER)).toBe(other)

  // The end of one leaves the other as it was.
  doing.follow(working(OTHER))
  expect([ doing.phrase(ONE), doing.phrase(OTHER) ]).toEqual([ "", other ])
  vi.advanceTimersByTime(5_000)
  expect(doing.phrase(OTHER)).not.toBe(other)
  expect(general).toContain(doing.phrase(OTHER))
})

test("two places share one timer, until both are gone", () => {
  doing.follow(working(ONE))
  const [ list, conversation ] = [ doing.show(ONE)!, doing.show(ONE)! ]
  expect(vi.getTimerCount()).toBe(1)
  list()
  expect(vi.getTimerCount()).toBe(1)
  conversation()
  expect(vi.getTimerCount()).toBe(0)
})

test("the time goes on while nobody looks", () => {
  doing.follow(working(ONE))
  doing.show(ONE)!()
  vi.advanceTimersByTime(3_000)
  const phrase = doing.phrase(ONE)
  doing.show(ONE)!()
  expect(doing.phrase(ONE)).toBe(phrase)
  vi.advanceTimersByTime(40_000)
  expect(vi.getTimerCount()).toBe(0)
  doing.show(ONE)
  expect(PHRASES.long).toContain(doing.phrase(ONE))
})

test("no timer is left when the turn ends, is stopped or its channel is gone", () => {
  for (const after of [ working(), [] ]) {
    doing.follow(working(ONE))
    const leave = doing.show(ONE)!
    doing.follow(after)
    expect(vi.getTimerCount()).toBe(0)
    expect(doing.show(ONE)).toBeUndefined()
    // The screen only goes away a moment later, and by then another turn may be there.
    doing.follow(working(ONE))
    doing.show(ONE)
    leave()
    expect(vi.getTimerCount()).toBe(1)
    expect(general).toContain(doing.phrase(ONE))
    doing.follow([])
  }
})
