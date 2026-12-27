import { SCHEMA, type Brew, type Coffee, type Database, type Day, type Entry } from "./db"

interface Collection<T> { saved: T[], deleted: number[] }

export interface Changes {
  schema: number
  epoch: string
  reset: boolean
  cursor: number
  more: boolean
  collections: {
    days: Collection<Day>, entries: Collection<Entry>, coffees: Collection<Coffee>, brews: Collection<Brew>
  }
  source: { read_at: string | null, failing: boolean, vault: string }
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
  const { days, entries, coffees, brews } = changes.collections

  await db.transaction("rw", [ db.days, db.entries, db.coffees, db.brews, db.state ], async () => {
    // Another tab got here first. The next round continues from its copy.
    if ((await db.state.get("copy"))?.cursor !== startedAt) return

    if (changes.reset) {
      await Promise.all([ db.days, db.entries, db.coffees, db.brews ].map((table) => table.clear()))
    }
    await db.days.bulkDelete(days.deleted)
    await db.entries.bulkDelete(entries.deleted)
    await db.coffees.bulkDelete(coffees.deleted)
    await db.brews.bulkDelete(brews.deleted)
    await db.days.bulkPut(days.saved)
    await db.entries.bulkPut(entries.saved)
    await db.coffees.bulkPut(coffees.saved)
    await db.brews.bulkPut(brews.saved)
    await db.state.put({
      key: "copy", schema: changes.schema, epoch: changes.epoch, cursor: changes.cursor,
      complete: !changes.more, readAt: changes.source.read_at, failing: changes.source.failing,
      vault: changes.source.vault
    })
  })
}
