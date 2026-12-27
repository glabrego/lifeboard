import { expect, test } from "vitest"
import { brewNumbers, filterBrews, grindPoints, lastDays, methods } from "../src/lib/coffee"
import { daysBefore, heading } from "../src/lib/dates"
import type { Brew } from "../src/lib/db"

const brew = (part: Partial<Brew>) => ({
  id: 1, coffee_id: 1, position: 1, date: "2030-01-10", method: "V60", clicks: null, grind: null, duration: null,
  dose_g: null, water_ml: null, temperature_c: null, ...part
}) as Brew

test("writes the numbers of a brew and skips the unknown ones", () => {
  const plain = (text: string) => text.replaceAll("\u00A0", " ")

  expect(plain(brewNumbers(brew({ clicks: 78, duration: "3:15", dose_g: 14.6, water_ml: 300, temperature_c: 92 }))))
    .toBe("78 cliques · 3:15 · 14,6 g · 300 ml · 92 °C")
  expect(brewNumbers(brew({ grind: "mista" }))).toBe("mista")
})

test("counts brews per day, across months", () => {
  const days = lastDays([ brew({ date: "2030-02-28" }), brew({ date: "2030-03-01" }), brew({ date: "2030-03-01" }) ], "2030-03-02", 3)
  expect(days).toEqual([
    { date: "2030-02-28", brews: 1 }, { date: "2030-03-01", brews: 2 }, { date: "2030-03-02", brews: 0 }
  ])
})

test("filters by method and by period, counting today", () => {
  const brews = [ brew({ id: 1, date: "2030-01-03" }), brew({ id: 2, date: "2030-01-04" }), brew({ id: 3, method: "Espresso" }) ]
  const ids = (method: string, days: number) => filterBrews(brews, { method, days }, "2030-01-10").map(({ id }) => id)

  expect(ids("", 0)).toEqual([ 1, 2, 3 ])
  expect(ids("", 7)).toEqual([ 2, 3 ])
  expect(ids("V60", 7)).toEqual([ 2 ])
  expect(methods([ ...brews ].reverse())).toEqual([ "V60", "Espresso" ])
})

test("draws the grind inside the chart, with the last brew always dated", () => {
  const points = grindPoints(Array.from({ length: 15 }, (_, i) => brew({ id: i, clicks: 70 + i })))

  expect(points[0]).toMatchObject({ x: 20, y: 82, value: 70 })
  expect(points.at(-1)).toMatchObject({ x: 320, y: 26, last: true, dated: true })
  expect(grindPoints([ brew({ clicks: 70 }), brew({ clicks: 70 }) ]).map(({ y }) => y)).toEqual([ 54, 54 ])
  expect(grindPoints([ brew({ clicks: 70 }), brew({}) ])).toEqual([])
})

test("writes dates in Portuguese", () => {
  expect(daysBefore("2030-01-01", 1)).toBe("2029-12-31")
  expect(heading("2030-01-16")).toBe("Quarta-feira, 16 de janeiro")
})
