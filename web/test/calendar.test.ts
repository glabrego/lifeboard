import { afterEach, beforeEach, expect, test } from "vitest"
import { calendar as view } from "../src/lib/calendar.svelte"
import { dayOf, hours, known, level, short, weeksOf } from "../src/lib/calendar"
import { monthsAfter } from "../src/lib/dates"
import type { Calendar, CalendarEvent } from "../src/lib/db"
import { withEdits } from "../src/lib/events"

const TODAY = "2030-01-10"
const zone = process.env.TZ
beforeEach(() => { process.env.TZ = "America/Sao_Paulo"; view.reset() })
afterEach(() => { process.env.TZ = zone })

const calendars: Calendar[] = [
  { id: 1, name: "Pessoal", kind: "details", counts: true }, { id: 2, name: "Trabalho", kind: "busy", counts: true }, { id: 3, name: "Corridas", kind: "details", counts: false }
]
let id = 0
const event = (starts_at: string, ends_at: string, calendar_id = 1): CalendarEvent => ({
  id: id += 1, calendar_id, external_id: `event${id}`, series_id: `series${id}`, title: `Event ${id}`, location: null, starts_at, ends_at, all_day: !starts_at.includes("T")
})
const at = (from: string, to: string, calendar?: number) => event(`${TODAY}T${from}:00-03:00`, `${TODAY}T${to}:00-03:00`, calendar)
const day = (events: CalendarEvent[], date = TODAY) => dayOf(withEdits(events, calendars, []), date)

test("the weeks go from Sunday to Saturday and complete the month", () => {
  const january = weeksOf("2030-01")
  expect([ january[0], january.at(-1), january.length ]).toEqual([ "2029-12-30", "2030-02-02", 35 ])
  // It starts on a Sunday and has exactly four weeks.
  expect(weeksOf("2026-02")).toHaveLength(28)
  expect(weeksOf("2030-06")).toHaveLength(42)
  expect(new Set(weeksOf("2030-06")).size).toBe(42)
})

test("months go through the year", () => {
  expect(monthsAfter("2030-12", 1)).toBe("2031-01")
  expect(monthsAfter("2030-01", -1)).toBe("2029-12")
})

test("what is at the same time counts once", () => {
  expect(day([ at("09:00", "10:00"), at("10:00", "10:30", 2) ]).minutes).toBe(90)
  expect(day([ at("09:00", "10:00"), at("09:30", "11:00", 2) ]).minutes).toBe(120)
  // One inside another, and then one that starts before the first ends.
  expect(day([ at("09:00", "12:00"), at("10:00", "10:30", 2), at("11:30", "13:00") ]).minutes).toBe(240)
})

test("only the calendars that take his time count, and the others are still listed", () => {
  const { minutes, events } = day([ at("09:00", "10:00"), at("14:00", "16:00", 3) ])
  expect([ minutes, events.length ]).toEqual([ 60, 2 ])
})

test("whole days are marked and don't count, also when they have times", () => {
  expect(day([ event(TODAY, "2030-01-11"), at("09:00", "10:00") ])).toMatchObject({ minutes: 60, whole: true })
  const away = [ event("2030-01-10T03:00:00Z", "2030-01-12T03:00:00Z", 2) ]
  expect(day(away)).toMatchObject({ minutes: 0, whole: true })
  expect(day(away, "2030-01-11")).toMatchObject({ minutes: 0, whole: true })
  expect(day(away, "2030-01-12")).toMatchObject({ minutes: 0, whole: false, events: [] })
})

test("each day has its part of what goes through midnight", () => {
  const party = [ event("2030-01-10T22:00:00-03:00", "2030-01-11T01:30:00-03:00") ]
  expect(day(party)).toMatchObject({ minutes: 120, whole: false })
  expect(day(party, "2030-01-11")).toMatchObject({ minutes: 90, whole: false })
})

test("the color follows the number that is shown", () => {
  expect([ 0, 15, 60, 149, 150, 240, 269, 270, 389, 390, 900 ].map(level)).toEqual([ 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4 ])
  const colors = new Map<string, number>()
  for (let minutes = 60; minutes < 1440; minutes += 1) {
    const text = short(minutes)
    expect(colors.get(text) ?? level(minutes)).toBe(level(minutes))
    colors.set(text, level(minutes))
  }
  expect([ 45, 60, 100, 370 ].map(short)).toEqual([ "45m", "1h", "2h", "6h" ])
  expect([ 45, 60, 65, 370 ].map(hours)).toEqual([ "45 min", "1h", "1h05", "6h10" ])
})

test("knows from the first event to where Google is read", () => {
  expect(known([], TODAY)).toEqual({ first: TODAY, last: "2030-07-09" })
  expect(known(withEdits([ at("09:00", "10:00"), event("2029-03-02", "2029-03-03") ], calendars, []), TODAY).first).toBe("2029-03-02")
  expect(known(withEdits([ event("2030-02-02", "2030-02-03") ], calendars, []), TODAY).first).toBe(TODAY)
})

test("the chosen day stays while the month turns, and today follows the clock", () => {
  expect([ view.day(TODAY), view.month(TODAY), view.day("2030-02-01"), view.month("2030-02-01") ]).toEqual([ TODAY, "2030-01", "2030-02-01", "2030-02" ])
  view.turn(-1, TODAY)
  expect([ view.day(TODAY), view.month(TODAY) ]).toEqual([ TODAY, "2029-12" ])
  view.choose("2030-02-02")
  expect(view.month(TODAY)).toBe("2030-02")
})

test("the way back from an event shows its day, unless it is already there", () => {
  const [ trip ] = withEdits([ event("2030-01-09", "2030-01-12") ], calendars, [])
  const [ later ] = withEdits([ event("2030-03-05", "2030-03-06") ], calendars, [])
  view.showDayOf(trip!, TODAY)
  expect(view.day(TODAY)).toBe(TODAY)
  view.showDayOf(later!, TODAY)
  expect([ view.day(TODAY), view.month(TODAY) ]).toEqual([ "2030-03-05", "2030-03" ])
})
