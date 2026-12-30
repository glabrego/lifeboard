import { expect, test } from "vitest"
import type { Day, Project, Task } from "../src/lib/db"
import { dayAndDate } from "../src/lib/dates"
import { parseInline, plain } from "../src/lib/markdown"
import { byArea, dayName, doneOn, isDayOff, lateness, linksIn, nameOf, ofProject, openTasks, otherDays, summary, upcoming, withoutTags, withProjects } from "../src/lib/tasks"

const TODAY = "2030-01-10" // A Thursday.
const projects = [
  { id: 1, name: "Casa", archived: false, work: false }, { id: 2, name: "Trabalho", archived: false, work: true }, { id: 3, name: "Antigo", archived: true, work: false }
] as Project[]
let id = 0
const task = (text: string, project_id: number, due_on: string | null, rest: Partial<Task> = {}) =>
  ({ id: id += 1, position: id, text, project_id, due_on, done_on: null, status: "open", priority: null, recurrence: null, description: null, ...rest }) as Task

const all = withProjects([
  task("late", 1, "2030-01-08"), task("low", 1, TODAY, { priority: "low" }), task("urgent", 1, TODAY, { priority: "high" }),
  task("work", 2, TODAY), task("routine", 1, "2030-01-09", { recurrence: "every day when done" }), task("archived", 3, TODAY),
  task("undated", 1, null), task("cancelled", 1, TODAY, { status: "cancelled" }),
  task("done", 1, "2030-01-07", { status: "done", done_on: TODAY }), task("done before", 2, null, { status: "done", done_on: "2030-01-09" }),
  task("monthly", 1, "2030-01-12", { recurrence: "every month" }), task("daily", 1, "2030-01-11", { recurrence: "every day when done" }),
  task("tomorrow", 2, "2030-01-11"), task("in a week", 1, "2030-01-17"), task("too far", 1, "2030-01-18"), task("no project", 9, TODAY)
], projects)
const texts = (tasks: Task[]) => tasks.map(({ text }) => text)

test("shows what is due, the most urgent first, and routines apart", () => {
  const open = openTasks(all, TODAY, false)
  expect(texts(open.once)).toEqual([ "urgent", "late", "work", "low" ])
  expect(texts(open.routines)).toEqual([ "routine" ])
  expect([ open.total, open.hidden ]).toEqual([ 5, 0 ])
})

test("leaves out tasks of work on days off, but says how many", () => {
  const open = openTasks(all, TODAY, true)
  expect(texts(open.once)).toEqual([ "urgent", "late", "low" ])
  expect([ open.total, open.hidden ]).toEqual([ 4, 1 ])
})

test("knows weekends by itself and holidays by the note", () => {
  expect([ "2030-01-11", "2030-01-12", "2030-01-13", "2030-01-14" ].map((date) => isDayOff(date))).toEqual([ false, true, true, false ])
  expect(isDayOff(TODAY, { day_off: true } as Day)).toBe(true)
  expect(isDayOff("2030-01-12", { day_off: false } as Day)).toBe(true)
})

test("finds what was done on a day, and what comes next", () => {
  expect(texts(doneOn(all, TODAY))).toEqual([ "done" ])
  expect(texts(doneOn(all, "2030-01-09"))).toEqual([ "done before" ])
  expect(texts(upcoming(all, TODAY, 7))).toEqual([ "tomorrow", "monthly", "in a week" ])
})

test("says how late a task is, except for routines", () => {
  expect([ "2030-01-10", "2030-01-09", "2030-01-02" ].map((due) => lateness(task("", 1, due), TODAY))).toEqual([ null, "de ontem", "desde 02/01" ])
  expect(lateness(all.find(({ text }) => text === "routine")!, TODAY)).toBeNull()
  expect(dayAndDate(TODAY)).toBe("qui, 10/01")
})

test("hides only the tags at the end", () => {
  const shown = (text: string) => plain(withoutTags(parseInline(text)))
  expect(shown("Descer o lixo ♻️ #casa #project/casa")).toBe("Descer o lixo ♻️")
  expect(shown("Perguntar em #canal-do-time sobre isso")).toBe("Perguntar em #canal-do-time sobre isso")
})

test("groups by area and project, with the most urgent first", () => {
  const places = [ { id: 1, name: "Casa", kind: "area", area_id: null }, { id: 2, name: "Reforma", kind: "project", area_id: 1 }, { id: 3, name: "Horta", kind: "area", area_id: null }, { id: 4, name: "Solto", kind: "project", area_id: null }, { id: 5, name: "Perdido", kind: "project", area_id: 9 } ] as Project[]
  const tasks = withProjects([ task("wall", 2, TODAY, { priority: "high" }), task("water", 3, TODAY), task("lamp", 1, TODAY), task("loose", 4, TODAY), task("lost", 5, TODAY) ], places)
  const groups = byArea(openTasks(tasks, TODAY, false).once)
  expect(groups.map(({ area, count, projects }) => [ area.name, count, ...projects.map(({ project, tasks }) => `${project.name}: ${texts(tasks)}`) ])).toEqual([
    [ "Casa", 2, "Casa: lamp", "Reforma: wall" ], [ "Horta", 1, "Horta: water" ], [ "Perdido", 1, "Perdido: lost" ], [ "Solto", 1, "Solto: loose" ]
  ])
})

test("shows everything in a project, also without a date or too far", () => {
  const { late, today, later, undated, routines, done, open } = ofProject(all, 1, TODAY)
  expect([ late, today, later, undated, routines, done ].map(texts)).toEqual([
    [ "late" ], [ "urgent", "low" ], [ "in a week", "too far" ], [ "undated" ], [ "routine", "daily", "monthly" ], [ "done" ]
  ])
  expect(open).toBe(9)
})

test("sums up the day", () => {
  const { once, routines } = openTasks(all, TODAY, false)
  expect(summary(once, routines, TODAY)).toBe("3 para hoje, 1 atrasada e 1 rotina")
  expect(summary(once.filter(({ text }) => text === "late"), [], TODAY)).toBe("1 atrasada")
  expect(summary([], routines, TODAY)).toBe("1 rotina")
  expect(summary([], [], TODAY)).toBe("Nada para hoje")
})

test("offers other days, once each and never the one it has", () => {
  const days = (today: string, due?: string) => otherDays(today, due).map(({ name, date }) => `${name} ${date.slice(5)}`)
  expect(days(TODAY, "2030-01-09")).toEqual([ "Hoje 01-10", "Amanhã 01-11", "Segunda 01-14", "Daqui a uma semana 01-17" ])
  expect(days(TODAY, TODAY)).toEqual([ "Amanhã 01-11", "Segunda 01-14", "Daqui a uma semana 01-17" ])
  expect(days("2030-01-13", "2030-01-12")).toEqual([ "Hoje 01-13", "Amanhã 01-14", "Daqui a uma semana 01-20" ]) // A Sunday.
  expect(days("2030-01-14", "2030-01-12")).toEqual([ "Hoje 01-14", "Amanhã 01-15", "Segunda 01-21" ])
})

test("names days near today without the year", () => {
  expect([ TODAY, "2030-01-09", "2029-12-28", "2030-01-14", "2030-12-24" ].map((date) => dayName(date, TODAY))).toEqual([ "hoje", "ontem", "sex, 28/12", "seg, 14/01", "ter, 24/12/2030" ])
})

test("finds the links that the name of a task hides", () => {
  const written = "Ligar pro [[Fulano de Tal|Fulano]] sobre a **[porta](https://example.com)** #casa"
  expect(nameOf(task(written, 1, null))).toBe("Ligar pro Fulano sobre a porta")
  expect(linksIn(parseInline(written)).map((link) => plain([ link ]))).toEqual([ "Fulano", "porta" ])
})
