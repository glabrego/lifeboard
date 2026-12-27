import { expect, test } from "vitest"
import { monthName } from "../src/lib/dates"
import type { LogDay } from "../src/lib/log"
import { byMonth, distance, kinds, totals, workouts } from "../src/lib/workouts"

const workout = (kind: string, distance_m: number | null, duration_s: number | null) => ({ kind, distance_m, duration_s })
const route = (title: string) => ({ kind: "route", title })
const all = workouts([
  { date: "2029-12-31", entries: [
    { id: 1, text: "[Joguei tênis de mesa](https://www.strava.com/activities/1) por 1h08", cards: [], workout: workout("other", null, 4080) }
  ] },
  { date: "2030-01-02", entries: [
    { id: 2, text: "Só texto", cards: [], workout: null },
    { id: 3, text: "[Pedalei](https://www.strava.com/activities/2) 16,7 km", cards: [ route("Pedal de **quarta**") ], workout: workout("ride", 16700, 3360) },
    { id: 4, text: "[Nadei](https://www.strava.com/activities/3) 160 m", cards: [ { kind: "photo", title: "Na piscina" } ], workout: workout("swim", 160, 2220) }
  ] },
  { date: "2030-01-03", entries: [ { id: 5, text: "[Pedalei](https://www.strava.com/activities/4)", cards: [], workout: workout("ride", 3300, 600) } ] }
] as unknown as LogDay[])

test("lists workouts, latest first, named after their route or what he did", () => {
  expect(all.map(({ id, date, title }) => [ id, date, title ])).toEqual([
    [ 5, "2030-01-03", "Pedalei" ], [ 4, "2030-01-02", "Nadei" ], [ 3, "2030-01-02", "Pedal de quarta" ], [ 1, "2029-12-31", "Joguei tênis de mesa" ]
  ])
})

test("groups them by month and offers the kinds in use", () => {
  expect(byMonth(all).map(({ month, workouts }) => [ month, workouts.length ])).toEqual([ [ "2030-01", 3 ], [ "2029-12", 1 ] ])
  expect(kinds(all)).toEqual([ "ride", "swim", "other" ])
  expect(monthName("2030-01")).toBe("Janeiro de 2030")
})

test("adds up only what is known", () => {
  expect(totals(all.map(({ workout }) => workout))).toBe("20,2 km · 2h51")
  expect(totals([ all.at(-1)!.workout ])).toBe("1h08")
  expect([ 160, 5000, 10100 ].map(distance)).toEqual([ "160 m", "5 km", "10,1 km" ])
})
