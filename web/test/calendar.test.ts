import { afterEach, beforeEach, expect, test } from "vitest"
import { calendar as view } from "../src/lib/calendar-view"
import { dayOf, daysOf, hours, known, level, short, weeksOf } from "../src/lib/calendar"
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

test("the days go from the first known to the last one, each with its events", () => {
  const events = withEdits([ event("2029-12-31", "2030-01-02"), at("09:00", "10:00"), event("2030-01-10T22:00:00-03:00", "2030-01-11T01:30:00-03:00") ], calendars, [])
  const days = daysOf(events, TODAY)
  expect([ days[0]!.date, days.at(-1)!.date, days.length ]).toEqual([ "2029-12-31", "2030-07-09", 191 ])
  expect(days.filter(({ events }) => events.length).map(({ date, events, minutes }) => [ date, events.length, minutes ]))
    .toEqual([ [ "2029-12-31", 1, 0 ], [ "2030-01-01", 1, 0 ], [ TODAY, 2, 180 ], [ "2030-01-11", 1, 90 ] ])
  // The same as looking for them day by day.
  expect(days).toEqual(days.map(({ date }) => dayOf(events, date)))
})

test("what began long before is in the days that are known", () => {
  const days = daysOf(withEdits([ event("2020-01-01", "2031-01-01") ], calendars, []), TODAY)
  expect([ days[0]!.date, days.length, days.every(({ whole }) => whole) ]).toEqual([ "2029-01-10", 546, true ])
})

test("the weeks go from Sunday to Saturday, with room for the days that aren't known", () => {
  const days = daysOf([], TODAY) // A Thursday.
  const weeks = weeksOf(days)
  expect(weeks[0]!.map((day) => day?.date.slice(8))).toEqual([ undefined, undefined, undefined, undefined, "10", "11", "12" ])
  expect(weeks[1]!.map((day) => day?.date.slice(8))).toEqual([ "13", "14", "15", "16", "17", "18", "19" ])
  expect(weeks.flat().filter(Boolean)).toEqual(days)
  expect(weeks.slice(0, -1).every((week) => week.length === 7)).toBe(true)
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

test("the way back from an event is to where he was, or to its day when he came from another screen", () => {
  const [ later ] = withEdits([ event("2030-03-05", "2030-03-06") ], calendars, [])
  view.place = { day: TODAY, offset: 40, folded: true }
  view.showDayOf(later!)
  expect(view.place).toEqual({ day: TODAY, offset: 40, folded: true })
  view.reset()
  view.showDayOf(later!)
  expect(view.place).toMatchObject({ day: "2030-03-05", offset: 0 })
})
