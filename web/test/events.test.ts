import { afterEach, beforeEach, expect, test } from "vitest"
import type { Calendar, CalendarEvent, EventEdit } from "../src/lib/db"
import { changesTo, eventsOn, fieldsOf, period, rebase, startAt, timeOn, withEdits } from "../src/lib/events"

const TODAY = "2030-01-10" // A Thursday.
const zone = process.env.TZ
beforeEach(() => { process.env.TZ = "America/Sao_Paulo" })
afterEach(() => { process.env.TZ = zone })

const calendars: Calendar[] = [ { id: 1, name: "Pessoal", kind: "details", counts: true }, { id: 2, name: "Trabalho", kind: "busy", counts: true } ]
let id = 0
const event = (starts_at: string, ends_at: string, rest: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: id += 1, calendar_id: 1, external_id: `event${id}`, series_id: `series${id}`, title: `Event ${id}`, location: null, starts_at, ends_at,
  all_day: !starts_at.includes("T"), ...rest
})
const edit = (rest: Partial<EventEdit>): EventEdit => ({ id: id += 1, calendar_id: 2, series_id: "daily", external_id: null, title: null, location: null, note: null, ...rest })
const daily = (day: string) => event(`${day}T13:45:00Z`, `${day}T14:30:00Z`, { calendar_id: 2, series_id: "daily", external_id: `daily_${day.replaceAll("-", "")}T134500Z`, title: null })
const titles = (events: { title: string }[]) => events.map(({ title }) => title)

test("puts what he wrote over the series, and over that what he wrote about one day", () => {
  const days = [ daily("2030-01-10"), daily("2030-01-11") ]
  expect(titles(withEdits(days, calendars, []))).toEqual([ "Ocupado", "Ocupado" ])

  const [ first, second ] = withEdits(days, calendars, [
    edit({ title: "Reunião do time", location: "Sala 1" }), edit({ external_id: days[1]!.external_id, title: "Retrospectiva", note: "Só hoje" }),
    edit({ calendar_id: 1, title: "De outra agenda" })
  ])
  expect(first).toMatchObject({ title: "Reunião do time", location: "Sala 1", note: null, date: TODAY, time: "10:45", endTime: "11:30", calendar: "Trabalho", busy: true, repeats: true })
  expect(second).toMatchObject({ title: "Retrospectiva", location: "Sala 1", note: "Só hoje", date: "2030-01-11" })
})

test("keeps the title from Google, and says when there is none", () => {
  const all = withEdits([ event(TODAY, "2030-01-11", { title: "Feriado" }), event(TODAY, "2030-01-11", { title: null }), event(TODAY, "2030-01-11", { calendar_id: 9 }) ], calendars, [])
  expect(titles(all)).toEqual([ "Feriado", "Sem título" ])
  expect(all[0]!.repeats).toBe(false)
})

test("lists a day with whole days first, then by time, including what comes from the day before", () => {
  const all = withEdits([
    event("2030-01-10T17:00:00Z", "2030-01-10T18:00:00Z", { title: "late" }), event("2030-01-10T12:00:00Z", "2030-01-10T13:00:00Z", { title: "early" }),
    event("2030-01-09", "2030-01-12", { title: "trip" }), event("2030-01-10T01:00:00Z", "2030-01-10T04:00:00Z", { title: "party" }),
    event("2030-01-09T23:00:00Z", "2030-01-10T03:00:00Z", { title: "until midnight" }), event("2030-01-08", "2030-01-10", { title: "over" }),
    event("2030-01-09T12:00:00Z", "2030-01-11T12:00:00Z", { title: "through" })
  ], calendars, [])
  const today = eventsOn(all, TODAY)
  expect(today.map((one) => [ one.title, timeOn(one, TODAY) ])).toEqual([
    [ "trip", "dia todo" ], [ "through", "dia todo" ], [ "party", "até 01:00" ], [ "early", "09:00" ], [ "late", "14:00" ]
  ])
  expect(titles(eventsOn(all, "2030-01-11"))).toEqual([ "trip", "through" ])
  expect(eventsOn(all, "2030-01-12")).toEqual([])
})

test("whole days don't move with the time zone, and times do", () => {
  const events = [ event(TODAY, "2030-01-11"), event("2030-01-11T01:00:00Z", "2030-01-11T02:00:00Z") ]
  const seen = [ "Pacific/Kiritimati", "America/Sao_Paulo", "Pacific/Pago_Pago" ].map((TZ) => {
    process.env.TZ = TZ
    return withEdits(events, calendars, []).sort((a, b) => a.id - b.id).map(({ date, lastDate, time }) => [ date, lastDate, time ])
  })
  expect(seen.map(([ whole ]) => whole)).toEqual(Array(3).fill([ TODAY, TODAY, null ]))
  expect(seen.map(([ , timed ]) => timed)).toEqual([ [ "2030-01-11", "2030-01-11", "15:00" ], [ TODAY, TODAY, "22:00" ], [ TODAY, TODAY, "14:00" ] ])
})

test("says when it is", () => {
  const says = (starts: string, ends: string) => period(withEdits([ event(starts, ends) ], calendars, [])[0]!, TODAY)
  expect(says(TODAY, "2030-01-11")).toBe("Quinta-feira, 10 de janeiro, o dia todo")
  expect(says(TODAY, "2030-01-13")).toBe("Quinta-feira, 10 de janeiro a sáb, 12/01")
  expect(says("2030-01-10T13:45:00Z", "2030-01-10T14:30:00Z")).toBe("Quinta-feira, 10 de janeiro, 10:45 às 11:30")
  expect(says("2030-01-11T01:00:00Z", "2030-01-11T04:00:00Z")).toBe("Quinta-feira, 10 de janeiro, 22:00, até sex, 11/01, 01:00")
})

test("sends only what changed, with the end of whole days as Google has it", () => {
  const call = event("2030-01-10T13:45:00Z", "2030-01-10T14:30:00Z", { title: "Dentista", location: "Rua A" })
  const fields = fieldsOf(call)
  expect(fields).toEqual({ title: "Dentista", location: "Rua A", starts: "2030-01-10T10:45", ends: "2030-01-10T11:30" })
  expect(changesTo(call, fields)).toEqual({})
  expect(changesTo(call, { ...fields, location: "", starts: "2030-01-10T11:00" })).toEqual({ location: "", starts_at: "2030-01-10T14:00:00.000Z" })

  const trip = event("2030-02-15", "2030-02-18")
  expect(fieldsOf(trip)).toMatchObject({ starts: "2030-02-15", ends: "2030-02-17" })
  expect(changesTo(trip, { ...fieldsOf(trip), ends: "2030-02-28" })).toEqual({ ends_at: "2030-03-01" })
})

test("moving the start moves the end, also when the clocks change", () => {
  const fields = { title: "", location: "", starts: "2030-01-10T23:00", ends: "2030-01-11T00:30" }
  expect(startAt(fields, "2030-01-12T08:00")).toMatchObject({ starts: "2030-01-12T08:00", ends: "2030-01-12T09:30" })
  expect(startAt({ ...fields, starts: "2030-02-15", ends: "2030-02-17" }, "2030-02-27")).toMatchObject({ ends: "2030-03-01" })
  expect(startAt(fields, "")).toMatchObject({ starts: "", ends: "2030-01-11T00:30" })

  process.env.TZ = "America/New_York"
  expect(startAt({ ...fields, starts: "2030-03-09T09:00", ends: "2030-03-09T10:00" }, "2030-03-11T09:00").ends).toBe("2030-03-11T10:00")
  expect(startAt({ ...fields, starts: "2030-03-09", ends: "2030-03-11" }, "2030-03-15").ends).toBe("2030-03-17")
  expect(startAt({ ...fields, starts: "2030-11-02", ends: "2030-11-04" }, "2030-11-15").ends).toBe("2030-11-17")
})

test("follows what changed in Google, except where he wrote", () => {
  const before = { title: "A", location: "X", starts: "1", ends: "2" }
  expect(rebase({ ...before, title: "Mine" }, before, { title: "B", location: "Y", starts: "3", ends: "4" })).toEqual({ title: "Mine", location: "Y", starts: "3", ends: "4" })
})

test("two whole days with times are whole on both", () => {
  const [ away ] = withEdits([ event("2030-01-10T03:00:00Z", "2030-01-12T03:00:00Z") ], calendars, [])
  expect([ "2030-01-10", "2030-01-11" ].map((date) => timeOn(away!, date))).toEqual([ "dia todo", "dia todo" ])
})
