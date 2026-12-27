import { Dexie, type EntityTable } from "dexie"

export interface Coffee {
  id: number
  name: string
  roaster: string | null
  package: string | null
  details: [ string, string ][]
  problems: { line?: number, reason: string }[]
  note_url: string
}

export interface Brew {
  id: number
  coffee_id: number
  position: number
  date: string
  method: string
  grinder: string | null
  setup: string | null
  grind: string | null
  clicks: number | null
  dose_g: number | null
  duration: string | null
  duration_s: number | null
  yield_g: number | null
  ratio: string | null
  water_ml: number | null
  temperature_c: number | null
  result: string | null
}

// How far this device's copy goes.
export interface Copy {
  key: "copy"
  epoch: string
  cursor: number
  complete: boolean
  readAt: string | null
  failing: boolean
}

// The shape of the data. Raise it together with ChangeFeed::SCHEMA.
export const SCHEMA = 1

export type Database = Dexie & {
  coffees: EntityTable<Coffee, "id">
  brews: EntityTable<Brew, "id">
  state: EntityTable<Copy, "key">
}

export function openDatabase(name = "lifeboard"): Database {
  const db = new Dexie(name) as Database
  db.version(1).stores({ coffees: "id", brews: "id", state: "key" })
  return db
}

export function clearDatabase(db: Database): Promise<void> {
  return db.transaction("rw", db.coffees, db.brews, db.state, async () => {
    await Promise.all([ db.coffees.clear(), db.brews.clear(), db.state.clear() ])
  })
}

export const db = openDatabase()
