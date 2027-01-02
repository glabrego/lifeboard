import { Dexie, type EntityTable } from "dexie"
import type { Forecast } from "./weather"

// A day of the daily log.
export interface Day { id: number, date: string, weather: string | null, day_off: boolean }

// A line of the log. The text has Markdown: see markdown.ts.
export interface Entry {
  id: number
  day_id: number
  position: number
  time: string | null
  text: string
  tags: string[]
  cards: Card[]
  workout: Workout | null
  fill_up: FillUp | null
  reading: Reading | null
}

// Numbers read from the text of an entry.
export interface Workout { kind: "ride" | "walk" | "run" | "swim" | "other", distance_m: number | null, duration_s: number | null }

export interface FillUp {
  liters: number
  total: number | null
  price_per_liter: number | null
  odometer_km: number | null
  km_per_liter: number | null
}

export interface Reading { book: string, percent: number, minutes: number | null }

export interface Card {
  kind: "place" | "route" | "photo" | "review"
  title: string
  subtitle: string | null
  url: string | null
  note: string | null
  collapsed: boolean
  images: CardImage[]
  // Only in a review: what it is about, and what he thought.
  about: string | null
  rating: Rating | null
}

export type Rating = "disliked" | "decent" | "liked" | "loved"

export interface CardImage {
  digest: string
  width: number
  height: number
  position: number
  theme: "light" | "dark" | null
}

export interface Coffee {
  id: number
  name: string
  roaster: string | null
  package: string | null
  details: [ string, string ][]
  problems: { line?: number, reason: string }[]
  note: string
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

// A note with tasks: an area, or a project that may belong to one.
export interface Project {
  id: number
  name: string
  kind: "area" | "project"
  area_id: number | null
  archived: boolean
  work: boolean
}

export interface Task {
  id: number
  project_id: number
  position: number
  text: string
  description: string | null
  status: "open" | "done" | "cancelled"
  priority: "high" | "medium" | "low" | null
  recurrence: string | null
  due_on: string | null
  done_on: string | null
}

// One that only shares when he is busy has no titles or places.
export interface Calendar { id: number, name: string, kind: "details" | "busy", counts: boolean }

// An event as it is in Google: see events.ts for how it is shown. The times are
// in UTC. When it takes the whole day they are dates, and the end is the day
// after the last one.
export interface CalendarEvent {
  id: number
  calendar_id: number
  external_id: string
  series_id: string
  title: string | null
  location: string | null
  starts_at: string
  ends_at: string
  all_day: boolean
}

// What he wrote about a day of a series or, without external_id, all of it.
export interface EventEdit {
  id: number
  calendar_id: number
  series_id: string
  external_id: string | null
  title: string | null
  location: string | null
  note: string | null
}

// A conversation with the assistant. A temporary one is deleted some days after its last
// message. The main channel can't be deleted.
export interface Channel {
  id: number
  name: string
  position: number
  read_at: string | null
  working: boolean
  // What the assistant is doing, when that is known.
  doing: "searching" | "retrying" | null
  kind: "channel" | "temporary"
  // What the assistant follows in this channel.
  instructions: string | null
  main: boolean
}

// A photo or file of a message. The small copy is an image like the ones of the
// log, and only photos have it. The original is deleted after some time.
// A voice is what he recorded, with its transcript, or an answer that was spoken.
// The transcript is null until it arrives, and empty when nobody understood it.
export interface Attachment {
  id: number
  kind: "photo" | "video" | "audio" | "voice" | "file"
  name: string
  type: string
  bytes: number
  digest: string | null
  width: number | null
  height: number | null
  seconds: number | null
  // How loud a voice is, from its beginning to its end: 64 digits from 0 to f.
  wave: string | null
  transcript: string | null
  original: boolean
}

export interface Message {
  id: number
  channel_id: number
  author: "owner" | "assistant"
  text: string
  state: "waiting" | "delivered" | "writing" | "done"
  // The spoken version of an answer: asked for, being made, or not possible. Null when
  // nobody asked, and again when it is among the attachments.
  speech: "asked" | "making" | "failed" | null
  // What he captured to become a task or an event.
  intent: "task" | "event" | null
  sent_at: string
  questions: Question[]
  attachments: Attachment[]
}

// Buttons under a message. Each one closes by itself, when answered or not needed
// anymore. A suggestion also has its own text, and what came of it.
export interface Question {
  id: number
  open: boolean
  text: string | null
  outcome: "running" | "done" | "failed" | null
  result: string | null
  options: { id: number, label: string, style: string | null, chosen: boolean }[]
}

// What the assistant does when a message starts with "/" and one of these names. The
// hint is what can come after it, such as "[name]". See commands.ts.
export interface Command { id: number, name: string, kind: "command" | "skill", description: string, hint: string, aliases: string[] }

// How far this device's copy goes.
export interface Copy {
  key: "copy"
  schema: number
  epoch: string
  cursor: number
  complete: boolean
  readAt: string | null
  failing: boolean
  vault: string
  google: { read_at: string | null, failing: boolean }
  // Null without a city, and missing in older copies.
  forecast?: Forecast | null
  // Missing in older copies.
  assistant?: { online: boolean }
  // Null when no folder was chosen for it, and missing in older copies.
  backup?: { read_at: string | null, failing: boolean } | null
}

// The shape of the data. Raise it together with ChangeFeed::SCHEMA.
export const SCHEMA = 13

export type Database = Dexie & {
  days: EntityTable<Day, "id">
  entries: EntityTable<Entry, "id">
  coffees: EntityTable<Coffee, "id">
  brews: EntityTable<Brew, "id">
  projects: EntityTable<Project, "id">
  tasks: EntityTable<Task, "id">
  calendars: EntityTable<Calendar, "id">
  events: EntityTable<CalendarEvent, "id">
  event_edits: EntityTable<EventEdit, "id">
  channels: EntityTable<Channel, "id">
  messages: EntityTable<Message, "id">
  commands: EntityTable<Command, "id">
  state: EntityTable<Copy, "key">
}

export function openDatabase(name = "lifeboard"): Database {
  const db = new Dexie(name) as Database
  db.version(1).stores({ coffees: "id", brews: "id", state: "key" })
  db.version(2).stores({ days: "id", entries: "id" })
  db.version(3).stores({ projects: "id", tasks: "id" })
  db.version(4).stores({ calendars: "id", events: "id", event_edits: "id" })
  db.version(5).stores({ channels: "id", messages: "id" })
  db.version(6).stores({ commands: "id" })
  // What is already here is shown until the new copy arrives, or without a connection.
  db.version(7).stores({}).upgrade((change) => change.table("messages").toCollection().modify({ attachments: [] }))
  db.version(8).stores({}).upgrade((change) => change.table("messages").toCollection().modify((message) => {
    message.questions = message.question ? [ { text: null, outcome: null, result: null, ...message.question } ] : []
    delete message.question
  }))
  db.version(9).stores({}).upgrade((change) => change.table("messages").toCollection().modify((message) => {
    message.speech = null
    message.attachments = message.attachments.map((file: object) => ({ seconds: null, wave: null, transcript: null, ...file }))
  }))
  db.version(10).stores({}).upgrade(async (change) => {
    await change.table("channels").toCollection().modify((channel) => { Object.assign(channel, { kind: "channel", instructions: null, main: channel.position === 1 }) })
    await change.table("messages").toCollection().modify({ intent: null })
  })
  db.version(11).stores({}).upgrade((change) => change.table("channels").toCollection().modify({ doing: null }))
  db.version(12).stores({}).upgrade((change) => change.table("calendars").toCollection().modify({ counts: true }))
  return db
}

export function clearDatabase(db: Database): Promise<void> {
  return db.transaction("rw", db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()))
  })
}

export const db = openDatabase()
