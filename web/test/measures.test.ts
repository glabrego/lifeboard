import { expect, test } from "vitest"
import { bars, BARS } from "../src/lib/charts"
import type { FillUp, Reading, Workout } from "../src/lib/db"
import type { LogDay } from "../src/lib/log"
import { consumption, currentBook, duration, measured, weeks } from "../src/lib/measures"

let id = 0
const at = <T>(date: string, value: unknown) => ({ id: id += 1, date, value: value as T })
const workout = (date: string, kind: string, km: number | null, minutes = 30) =>
  at<Workout>(date, { kind, distance_m: km && km * 1000, duration_s: minutes * 60 })

test("finds the entries with numbers, in order", () => {
  const days = [
    { date: "2030-01-01", entries: [ { id: 1, workout: { kind: "ride" } }, { id: 2, workout: null } ] },
    { date: "2030-01-02", entries: [ { id: 3, workout: { kind: "run" } } ] }
  ] as unknown as LogDay[]
  expect(measured(days, "workout").map(({ id, date }) => [ id, date ])).toEqual([ [ 1, "2030-01-01" ], [ 3, "2030-01-02" ] ])
})

test("adds up weeks from Monday to Sunday", () => {
  // 2030-01-13 is a Sunday.
  const all = [
    workout("2029-12-30", "ride", 99), workout("2029-12-31", "ride", 20), workout("2030-01-06", "walk", 5),
    workout("2030-01-07", "run", 4), workout("2030-01-13", "ride", 10.5), workout("2030-01-13", "other", null, 63)
  ]
  expect(weeks(all, "2030-01-13", 2)).toEqual([
    { start: "2029-12-31", workouts: 2, km: { ride: 20, other: 5 }, minutes: { ride: 30, other: 30 } },
    { start: "2030-01-07", workouts: 3, km: { ride: 10.5, other: 4 }, minutes: { ride: 30, other: 93 } }
  ])
  expect(weeks(all, "2030-01-14", 1)).toEqual([
    { start: "2030-01-14", workouts: 0, km: { ride: 0, other: 0 }, minutes: { ride: 0, other: 0 } }
  ])
})

test("stacks bars from the bottom, and draws nothing for empty weeks", () => {
  const [ full, half, empty ] = bars([ [ 6, 4 ], [ 5, 0 ], [ 0, 0 ] ])
  expect(full!.top).toBe(BARS.top)
  expect(full!.parts[0]!.y).toBeGreaterThan(full!.parts[1]!.y)
  expect(half!.parts.map(({ height }) => height)).toEqual([ BARS.plot / 2, 0 ])
  expect(empty!.top).toBe(BARS.top + BARS.plot)
  expect(empty!.x + empty!.width).toBeCloseTo(BARS.width, 0)
})

test("only full tanks have a consumption", () => {
  const fillUps = [ 11, null, 10.8, 11.3 ].map((km_per_liter, i) => at<FillUp>(`2030-01-0${i + 1}`, { km_per_liter }))
  expect(consumption(fillUps, 2).map(({ date, value }) => [ date, value ])).toEqual([ [ "2030-01-03", 10.8 ], [ "2030-01-04", 11.3 ] ])
})

test("follows the last book, with the time spent only on it", () => {
  const readings = [
    at<Reading>("2030-01-01", { book: "Outro", percent: 100, minutes: 30 }), at<Reading>("2030-01-02", { book: "Livro", percent: 45, minutes: null }),
    at<Reading>("2030-01-03", { book: "Livro", percent: 51, minutes: 26 }), at<Reading>("2030-01-04", { book: "Livro", percent: 60, minutes: 45 })
  ]
  expect(currentBook(readings)).toEqual({ book: "Livro", percent: 60, date: "2030-01-04", minutes: 71 })
  expect(currentBook([])).toBeUndefined()
  expect([ 26, 59.7, 60, 71 ].map(duration)).toEqual([ "26 min", "1h00", "1h00", "1h11" ])
})
