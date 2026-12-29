import { beforeAll, expect, test, vi } from "vitest"
import type { Card, CardImage, Day, Entry } from "../src/lib/db"
import { heading } from "../src/lib/dates"
import { assemble, dayPath, digests, neighbours, pictures, tagName, type LogDay } from "../src/lib/log"

const day = (date: string, entries = 1) => ({ date, entries: Array(entries).fill({}) }) as LogDay
const days = [ day("2029-12-30"), day("2030-01-02"), day("2030-01-03", 0), day("2030-01-05") ]

test("goes to the closest days that have something", () => {
  const dates = (date: string) => { const { before, after } = neighbours(days, date); return [ before?.date, after?.date ] }

  expect(dates("2030-01-02")).toEqual([ "2029-12-30", "2030-01-05" ])
  expect(dates("2030-01-04")).toEqual([ "2030-01-02", "2030-01-05" ])
  expect(dates("2029-12-30")).toEqual([ undefined, "2030-01-02" ])
  expect(dates("2031-01-01")).toEqual([ "2030-01-05", undefined ])
})

test("puts each entry in its day, in the order of the note", () => {
  const entry = (id: number, day_id: number, position: number) => ({ id, day_id, position, cards: [] as Card[] }) as Entry
  const log = assemble([ { id: 2, date: "2030-01-02" }, { id: 1, date: "2030-01-01" } ] as Day[], [ entry(1, 2, 2), entry(2, 2, 1) ])

  expect(log.map((day) => [ day.date, day.entries.map(({ id }) => id) ])).toEqual([ [ "2030-01-01", [] ], [ "2030-01-02", [ 2, 1 ] ] ])
})

test("pairs the light and dark versions of a map, and lists every image", () => {
  const image = (digest: string, position: number, theme: CardImage["theme"] = null) => ({ digest, position, theme }) as CardImage
  const map = { images: [ image("light", 1, "light"), image("dark", 1, "dark") ] } as Card
  const photos = { images: [ image("a", 1), image("b", 2) ] } as Card

  expect(pictures(map).map(({ image, dark }) => [ image.digest, dark?.digest ])).toEqual([ [ "light", "dark" ] ])
  expect(pictures(photos).map(({ image, dark }) => [ image.digest, dark?.digest ])).toEqual([ [ "a", undefined ], [ "b", undefined ] ])
  expect(digests([ { entries: [ { cards: [ map ] } ] }, { entries: [ { cards: [ photos ] } ] } ] as LogDay[])).toEqual([ "a", "b", "light", "dark" ])
})

test("names the tags of the log, and leaves the others as written", () => {
  expect([ "log/cafe", "log/viagem", "til" ].map(tagName)).toEqual([ "café", "viagem", "#til" ])
})

test("today is the home screen", () => {
  expect(dayPath("2030-01-05", "2030-01-05")).toBe("/")
  expect(dayPath("2030-01-02", "2030-01-05")).toBe("/dias/2030-01-02")
})

test("says the year of days in other years", () => {
  expect(heading("2029-12-30", "2030-01-05")).toBe("Domingo, 30 de dezembro de 2029")
  expect(heading("2030-01-02", "2030-01-05")).toBe("Quarta-feira, 2 de janeiro")
})

let router: typeof import("../src/lib/router.svelte")
beforeAll(async () => {
  vi.stubGlobal("location", { pathname: "/" })
  router = await import("../src/lib/router.svelte")
})

test("later days come from one side and earlier days from the other", () => {
  expect(router.direction("/", "/dias/2030-01-02")).toBe("out")
  expect(router.direction("/dias/2030-01-02", "/dias/2030-01-05")).toBe("in")
  expect(router.direction("/dias/2030-01-05", "/")).toBe("in")
  expect(router.direction("/cafes", "/cafes/1")).toBe("in")
  expect(router.direction("/cafes/1", "/cafes")).toBe("out")
  expect(router.direction("/", "/tarefas")).toBe("across")
  expect(router.direction("/dias/2030-01-05", "/cafes/1")).toBe("across")
})

test("events are inside the calendar", () => {
  expect(router.match("/calendario")).toEqual({ screen: "calendar" })
  expect(router.direction("/calendario", "/compromissos/3")).toBe("in")
  expect(router.direction("/compromissos/3", "/calendario")).toBe("out")
  expect(router.direction("/compromissos/3", "/tarefas")).toBe("across")
})

test("coffees and workouts are inside the home", () => {
  expect(router.direction("/", "/cafes")).toBe("in")
  expect(router.direction("/", "/treinos/4")).toBe("in")
  expect(router.direction("/treinos", "/")).toBe("out")
  expect(router.direction("/cafes/3", "/")).toBe("out")
})
