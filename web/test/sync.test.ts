import "fake-indexeddb/auto"
import { Dexie } from "dexie"
import { afterEach, beforeEach, expect, test } from "vitest"
import { openDatabase, SCHEMA, type Brew, type Coffee, type Database, type Day } from "../src/lib/db"
import { Outdated, sync, type Changes } from "../src/lib/sync"

const coffee = (id: number, name = `Coffee ${id}`) => ({ id, name }) as Coffee
const brew = (id: number, coffee_id: number) => ({ id, coffee_id }) as Brew

function changes(part: Partial<Changes> & { days?: Day[], coffees?: Coffee[], brews?: Brew[], gone?: number[] }): Changes {
  const { days = [], coffees = [], brews = [], gone = [], ...rest } = part
  return {
    schema: SCHEMA, epoch: "a", reset: false, cursor: 1, more: false,
    collections: { days: { saved: days, deleted: [] }, entries: { saved: [], deleted: [] }, coffees: { saved: coffees, deleted: gone }, brews: { saved: brews, deleted: [] }, projects: { saved: [], deleted: [] }, tasks: { saved: [], deleted: [] }, calendars: { saved: [], deleted: [] }, events: { saved: [], deleted: [] }, event_edits: { saved: [], deleted: [] }, channels: { saved: [], deleted: [] }, messages: { saved: [], deleted: [] }, commands: { saved: [], deleted: [] } },
    google: { read_at: null, failing: false },
    source: { read_at: "2030-01-10T12:00:00-03:00", failing: false, vault: "vault" }, ...rest
  }
}

// Answers with each part in turn and remembers what was asked.
function server(...parts: (Changes | Error)[]) {
  const asked: string[] = []
  return { asked, get: async (path: string) => {
    asked.push(path)
    const part = parts.shift()!
    if (part instanceof Error) throw part
    return part
  } }
}

let db: Database
let databases = 0
beforeEach(() => { db = openDatabase(`test-${databases += 1}`) })
afterEach(() => db.delete())

const names = async () => (await db.coffees.toArray()).map((coffee) => coffee.name)

test("asks for everything first and then only for what comes after", async () => {
  const { asked, get } = server(
    changes({ reset: true, cursor: 5, coffees: [ coffee(1), coffee(2) ], brews: [ brew(1, 1) ] }),
    changes({ cursor: 7, coffees: [ coffee(1, "New name") ], gone: [ 2 ] })
  )
  await sync(db, get)
  await sync(db, get)

  expect(asked).toEqual([ "/api/v1/changes", "/api/v1/changes?epoch=a&since=5" ])
  expect(await names()).toEqual([ "New name" ])
  expect(await db.brews.count()).toBe(1)
  expect(await db.state.get("copy")).toMatchObject({ cursor: 7, complete: true })
})

test("leaves out what is only for the native app", async () => {
  const job = { id: 7, channel_id: 1, title: "Horta nova", helpers: [] }
  const withJobs = (part: Parameters<typeof changes>[0]) => {
    const all = changes(part)
    return { ...all, collections: { ...all.collections, jobs: { saved: [ job ], deleted: [ 6 ] } } }
  }
  await sync(db, server(withJobs({ reset: true, cursor: 5, coffees: [ coffee(1) ] })).get)
  await sync(db, server(withJobs({ cursor: 6, coffees: [ coffee(2) ] })).get)

  expect(await names()).toEqual([ "Coffee 1", "Coffee 2" ])
  expect(await db.state.get("copy")).toMatchObject({ cursor: 6, complete: true })
  expect(db.tables.map((table) => table.name)).not.toContain("jobs")
})

test("continues an interrupted copy from the last part it saved", async () => {
  const interrupted = server(changes({ reset: true, cursor: 3, more: true, coffees: [ coffee(1) ] }), new Error("offline"))
  await expect(sync(db, interrupted.get)).rejects.toThrow("offline")
  expect(await db.state.get("copy")).toMatchObject({ cursor: 3, complete: false })

  const { asked, get } = server(changes({ cursor: 6, coffees: [ coffee(2) ] }))
  await sync(db, get)
  expect(asked).toEqual([ "/api/v1/changes?epoch=a&since=3" ])
  expect(await names()).toEqual([ "Coffee 1", "Coffee 2" ])
  expect((await db.state.get("copy"))?.complete).toBe(true)
})

test("starts over when the server's database is another one", async () => {
  await sync(db, server(changes({ reset: true, cursor: 9, coffees: [ coffee(1), coffee(2) ] })).get)
  await sync(db, server(changes({ reset: true, epoch: "b", cursor: 2, coffees: [ coffee(8) ] })).get)

  expect(await names()).toEqual([ "Coffee 8" ])
  expect(await db.state.get("copy")).toMatchObject({ epoch: "b", cursor: 2 })
})

test("keeps the copy when the server fails or sends data it doesn't understand", async () => {
  await sync(db, server(changes({ reset: true, coffees: [ coffee(1) ] })).get)

  await expect(sync(db, server(new Error("down")).get)).rejects.toThrow("down")
  await expect(sync(db, server(changes({ schema: SCHEMA + 1, reset: true })).get)).rejects.toThrow(Outdated)
  expect(await names()).toEqual([ "Coffee 1" ])
})

test("doesn't undo what another tab saved in the meantime", async () => {
  await sync(db, server(changes({ reset: true, cursor: 1, coffees: [ coffee(1, "Old") ] })).get)
  await sync(db, async () => {
    await db.coffees.put(coffee(1, "From the other tab"))
    await db.state.update("copy", { cursor: 4 })
    return changes({ cursor: 2, coffees: [ coffee(1, "Late") ] })
  })

  expect(await names()).toEqual([ "From the other tab" ])
  expect((await db.state.get("copy"))?.cursor).toBe(4)
})

test("replaces a copy in an older shape, and keeps it until then", async () => {
  await sync(db, server(changes({ reset: true, cursor: 5, coffees: [ coffee(1, "Old shape") ] })).get)
  await db.state.update("copy", { schema: SCHEMA - 1 })

  await expect(sync(db, server(new Error("offline")).get)).rejects.toThrow("offline")
  expect(await names()).toEqual([ "Old shape" ])

  const { asked, get } = server(changes({ reset: true, cursor: 5, coffees: [ coffee(2) ], days: [ { id: 1 } as Day ] }))
  await sync(db, get)
  expect(asked).toEqual([ "/api/v1/changes" ])
  expect(await names()).toEqual([ "Coffee 2" ])
  expect(await db.days.count()).toBe(1)
})

test("gives a place to the commands in a copy made before them", async () => {
  const name = db.name
  const old = new Dexie(name)
  old.version(5).stores({ days: "id", entries: "id", coffees: "id", brews: "id", projects: "id", tasks: "id", calendars: "id", events: "id", event_edits: "id", channels: "id", messages: "id", state: "key" })
  await old.table("coffees").put(coffee(1, "Before"))
  await old.table("state").put({ key: "copy", schema: 6, epoch: "a", cursor: 5, complete: true })
  old.close()

  expect(await names()).toEqual([ "Before" ])
  expect(await db.commands.count()).toBe(0)

  const everything = changes({ reset: true, cursor: 6, coffees: [ coffee(1, "After") ] })
  everything.collections.commands.saved = [ { id: 1, name: "new", kind: "command", description: "", hint: "", aliases: [ "reset" ] } ]
  const { asked, get } = server(everything)
  await sync(db, get)
  expect(asked).toEqual([ "/api/v1/changes" ])
  expect(await names()).toEqual([ "After" ])
  expect((await db.commands.toArray()).map(({ name }) => name)).toEqual([ "new" ])
})

test("gives lists of files and questions to the messages of a copy made before them", async () => {
  const old = new Dexie(db.name)
  old.version(6).stores({ channels: "id", messages: "id", commands: "id", state: "key" })
  await old.table("messages").bulkPut([ { id: 1, text: "Oi", question: null }, { id: 2, text: "Posso?", question: { id: 3, open: true, options: [] } } ])
  await old.table("channels").bulkPut([ { id: 1, position: 1 }, { id: 2, position: 2 } ])
  old.close()
  expect(await db.channels.toArray()).toEqual([
    { id: 1, position: 1, kind: "channel", instructions: null, doing: null, main: true },
    { id: 2, position: 2, kind: "channel", instructions: null, doing: null, main: false }
  ])
  expect(await db.messages.toArray()).toEqual([
    { id: 1, text: "Oi", speech: null, intent: null, attachments: [], questions: [] },
    { id: 2, text: "Posso?", speech: null, intent: null, attachments: [], questions: [ { id: 3, open: true, text: null, outcome: null, result: null, options: [] } ] }
  ])
})
