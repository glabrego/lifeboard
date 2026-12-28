import { expect, test } from "vitest"
import { complete, find, index, isCommand, typedName } from "../src/lib/commands"
import type { Command } from "../src/lib/db"

let id = 0
const command = (name: string, more: Partial<Command> = {}): Command => ({ id: id += 1, name, kind: "command", description: "", hint: "", aliases: [], ...more })
const skill = (name: string) => command(name, { kind: "skill" })
const list = index([
  skill("regar-plantas"), skill("ações-da-casa"), command("status"), command("restart"), command("resume"), command("new", { aliases: [ "reset" ] }),
  command("steer", { aliases: [ "s" ] }), command("autostart"), skill("start-day"), skill("reset-senha")
])
const names = (typed: string) => find(list, typed).map(({ name }) => name)

// The bar is the cursor.
const typed = (text: string) => typedName(text.replace("|", ""), text.indexOf("|"), text.indexOf("|"))

test("looks for a name only in the first word, when it starts with a slash", () => {
  expect(typed("/|")).toBe("")
  expect(typed("/sta|")).toBe("sta")
  expect(typed("/st|a depois")).toBe("sta")
  for (const text of [ "|", "sta|", "|/sta", "/sta |", "/sta\n|", "/sta depois|", "e/ou|", "oi /sta|", " /sta|", "/Users/x|", "/Us|ers/x", "//|" ]) {
    expect(typed(text), text).toBeNull()
  }
  expect(typedName("/sta", 1, 3)).toBeNull()
})

test("shows everything before a letter is typed, commands first", () => {
  expect(names("")).toEqual([ "autostart", "new", "restart", "resume", "status", "steer", "ações-da-casa", "regar-plantas", "reset-senha", "start-day" ])
})

test("puts names that start with it first, then the ones with it inside, then aliases", () => {
  expect(names("sta")).toEqual([ "status", "start-day", "autostart", "restart" ])
  expect(names("res")).toEqual([ "restart", "resume", "reset-senha", "new" ])
  expect(names("nada")).toEqual([])
})

test("the exact name comes before the others", () => {
  const list = index([ command("plan-week"), command("plan-day"), skill("plan") ])
  expect(find(list, "plan").map(({ name }) => name)).toEqual([ "plan", "plan-day", "plan-week" ])
})

test("ignores case, accents and the kind of dash", () => {
  expect(names("ACOES_da")).toEqual([ "ações-da-casa" ])
  expect(names("Regar_Pl")).toEqual([ "regar-plantas" ])
})

test("knows when what was typed is already the command", () => {
  const [ plants ] = find(list, "regar"), [ fresh ] = find(list, "new"), [ house ] = find(list, "acoes")
  expect(isCommand(plants!, "Regar_plantas")).toBe(true)
  expect(isCommand(plants!, "regar")).toBe(false)
  expect(isCommand(fresh!, "reset")).toBe(true)
  // Hermes doesn't ignore accents.
  expect(isCommand(house!, "acoes-da-casa")).toBe(false)
})

test("writes the name in the place of what was typed", () => {
  expect(complete("/st", "status")).toEqual({ text: "/status ", cursor: 8 })
  expect(complete("/st  amanhã\ncedo", "steer")).toEqual({ text: "/steer amanhã\ncedo", cursor: 7 })
})
