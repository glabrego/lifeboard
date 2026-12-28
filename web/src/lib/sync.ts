import type { Table } from "dexie"
import {
  SCHEMA, type Brew, type Calendar, type CalendarEvent, type Coffee, type Database, type Day, type Entry, type EventEdit, type Project, type Task
} from "./db"
import type { Forecast } from "./weather"

interface Collection<T> { saved: T[], deleted: number[] }

export interface Changes {
  schema: number
  epoch: string
  reset: boolean
  cursor: number
  more: boolean
  collections: {
    days: Collection<Day>, entries: Collection<Entry>, coffees: Collection<Coffee>, brews: Collection<Brew>
    projects: Collection<Project>, tasks: Collection<Task>
    calendars: Collection<Calendar>, events: Collection<CalendarEvent>, event_edits: Collection<EventEdit>
  }
  source: { read_at: string | null, failing: boolean, vault: string }
  google: { read_at: string | null, failing: boolean }
  forecast?: Forecast | null
  backup?: { read_at: string | null, failing: boolean } | null
}

// The server sends data this version of the front end doesn't understand.
export class Outdated extends Error {}

export type Fetch = (path: string) => Promise<Changes>

const TIMEOUT = 15000

export const fetchChanges: Fetch = async (path) => {
  const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) })
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.json()
}

// Brings this device's copy up to date. Each part is saved whole or not at
// all, so an interrupted copy continues from the last complete part.
export async function sync(db: Database, get: Fetch = fetchChanges): Promise<void> {
  for (;;) {
    const copy = await db.state.get("copy")
    // A copy in an older shape is still shown until the new one replaces it.
    const after = copy?.schema === SCHEMA ? `?epoch=${encodeURIComponent(copy.epoch)}&since=${copy.cursor}` : ""
    const changes = await get(`/api/v1/changes${after}`)
    if (changes.schema !== SCHEMA) throw new Outdated()

    await save(db, changes, copy?.cursor)
    if (!changes.more) return
  }
}

async function save(db: Database, changes: Changes, startedAt: number | undefined) {
  // Each collection has a table with the same name.
  const collections = Object.entries(changes.collections)
    .map(([ name, collection ]) => ({ table: db.table(name) as Table<unknown, number>, ...collection }))

  await db.transaction("rw", [ ...collections.map(({ table }) => table), db.state ], async () => {
    // Another tab got here first. The next round continues from its copy.
    if ((await db.state.get("copy"))?.cursor !== startedAt) return

    for (const { table, saved, deleted } of collections) {
      if (changes.reset) await table.clear()
      await table.bulkDelete(deleted)
      await table.bulkPut(saved)
    }
    await db.state.put({
      key: "copy", schema: changes.schema, epoch: changes.epoch, cursor: changes.cursor,
      complete: !changes.more, readAt: changes.source.read_at, failing: changes.source.failing,
      vault: changes.source.vault, google: changes.google, forecast: changes.forecast, backup: changes.backup
    })
  })
}
