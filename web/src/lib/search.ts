import { clock, conversationPath, said } from "./conversations"
import { dayAndYear, isoDate } from "./dates"
import type { Card, Channel, Message } from "./db"
import type { Appointment } from "./events"
import { dayPath, RATINGS, tagName, type LogDay } from "./log"
import { noteUrl, parseBlocks, parseInline, plain, type Inline } from "./markdown"
import { inWords, suggestionsOf } from "./suggestions"
import { withoutTags, type ProjectTask } from "./tasks"

// What can be searched, with the name of its filter. To add a type, name it
// here, write a function like logItems, and call it in Search.svelte.
export const TYPES = { log: "Log", tasks: "Tarefas", events: "Compromissos", messages: "Conversas" }
export type Type = keyof typeof TYPES

export interface Item {
  type: Type
  id: number
  // Still to be done or to happen. These come first, the nearest date on top.
  ahead: boolean
  date: string | null
  // What it is and when. Shown, but not searched.
  about: string
  // Tags, a project or a place. Shown next to that, and searched.
  name: string
  // The first is always shown, the others only when something in them matched.
  texts: string[]
  href: string
}

// Every entry of the log, latest first.
export function logItems(days: LogDay[], today: string): Item[] {
  return days.toReversed().flatMap(({ date, entries }) => {
    const when = dayAndYear(date, today)
    return entries.toReversed().map(({ id, time, text, tags, cards }) => ({
      type: "log", id, ahead: false, date,
      about: time ? `${when}, ${time}` : when,
      name: tags.map((tag) => tagName(`log/${tag}`)).join(", "),
      texts: [ visible(text, withoutLogTags), ...cards.map(cardText) ].filter(Boolean),
      href: `${dayPath(date, today)}#entry-${id}`
    }))
  })
}

export function taskItems(tasks: ProjectTask[], today: string, vault: string): Item[] {
  return tasks.map((task) => ({
    type: "tasks", id: task.id, ahead: task.status === "open" && !task.project.archived,
    date: task.done_on ?? task.due_on,
    about: `Tarefa ${state(task, today)}`,
    name: task.project.name,
    texts: [ visible(task.text, withoutTags), visible(task.description ?? "", withoutTags) ].filter(Boolean),
    href: noteUrl(vault, task.project.name)
  }))
}

// The events, in order of date. Days of a series that say the same are only one
// result, the next of them or else the last, or a meeting of every week would
// bury everything else.
export function eventItems(events: Appointment[], today: string): Item[] {
  const chosen = new Map<string, Appointment>()
  for (const event of events) {
    // There is nothing to find in a time that is only busy.
    if (event.busy && !event.edits.series && !event.edits.day) continue
    const { calendar_id, series_id } = event.event
    const key = event.repeats ? JSON.stringify([ calendar_id, series_id, event.title, event.location, event.note ]) : String(event.id)
    const other = chosen.get(key)
    if (!other || other.lastDate < today) chosen.set(key, event)
  }
  return [ ...chosen.values() ].map(({ id, title, location, note, date, lastDate, time, calendar, repeats }) => ({
    type: "events", id, ahead: lastDate >= today, date,
    about: `Compromisso em ${dayAndYear(date, today)}${time ? `, ${time}` : ""}${repeats ? ", se repete" : ""}`,
    name: calendar,
    texts: [ oneLine(title), oneLine(location ?? ""), visible(note ?? "", withoutTags) ].filter(Boolean),
    href: `/compromissos/${id}`
  }))
}

export function messageItems(messages: Message[], channels: Channel[], today: string): Item[] {
  const byId = new Map(channels.map((channel) => [ channel.id, channel ]))
  return messages.toSorted((a, b) => b.id - a.id).map((message) => {
    const { id, channel_id, author, sent_at, attachments } = message
    const date = isoDate(new Date(sent_at))
    const channel = byId.get(channel_id)
    return {
      type: "messages", id, ahead: false, date,
      about: `${author === "owner" ? "Você" : "Dobby"}, ${dayAndYear(date, today)}, ${clock(sent_at)}${channel?.kind === "temporary" ? " · conversa temporária" : ""}`,
      name: channel?.name ?? "",
      texts: [ ...new Set([ said(message), ...suggestionsOf(message).map(inWords), ...attachments.flatMap(({ kind, name }) => kind === "voice" ? [] : name) ]) ].filter(Boolean),
      href: `${conversationPath(channel_id)}#message-${id}`
    }
  })
}

function state({ status, due_on, done_on }: ProjectTask, today: string): string {
  if (status === "done") return done_on ? `concluída em ${dayAndYear(done_on, today)}` : "concluída"
  const [ name, due ] = status === "open" ? [ "aberta", "para" ] : [ "cancelada", "era para" ]
  return due_on ? `${name}, ${due} ${dayAndYear(due_on, today)}` : name
}

// The words on the screen, without Markdown, in one line.
function visible(text: string, shown: (text: Inline) => Inline): string {
  return oneLine(parseBlocks(text).map((block) =>
    "code" in block ? block.code : plain(shown("item" in block ? block.item : "quote" in block ? block.quote : block.text))).join(" "))
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

// They are in the name of the item.
const withoutLogTags = (text: Inline) =>
  text.filter((part) => typeof part === "string" || !("tag" in part) || !part.tag.startsWith("log/"))

const cardText = ({ title, about, subtitle, note, rating }: Card) =>
  [ plain(parseInline(title)), about, subtitle, note && plain(parseInline(note)), rating && RATINGS[rating] ].filter(Boolean).map((part) => oneLine(part!)).join(" · ")

// Without accents and case. "ã" can also be written as "a" and a separate
// accent, so both become the same.
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase()

export const words = (query: string) => [ ...new Set(fold(query).split(/\s+/).filter(Boolean)) ]

export interface Indexed extends Item { folded: string }

// Does the slow part only once, and puts the items in the order of the results.
export function index(items: Item[]): Indexed[] {
  return items.map((item) => ({ ...item, folded: fold([ ...item.texts, item.name ].join("\n")) })).sort(inOrder)
}

function inOrder(a: Item, b: Item): number {
  if (a.ahead !== b.ahead) return a.ahead ? -1 : 1
  if (a.date === b.date) return 0
  if (!a.date || !b.date) return a.date ? -1 : 1
  return (a.date < b.date) === a.ahead ? -1 : 1
}

export const find = (items: Indexed[], words: string[]) =>
  words.length ? items.filter(({ folded }) => words.every((word) => folded.includes(word))) : []

export function countByType(items: Item[]): Record<Type, number> {
  const counts = Object.fromEntries(Object.keys(TYPES).map((type) => [ type, 0 ])) as Record<Type, number>
  for (const { type } of items) counts[type] += 1
  return counts
}

export interface Piece { text: string, match: boolean }
interface Match { word: string, start: number, end: number }

const LENGTH = 180
const BEFORE = 50

// The text in pieces, to mark the ones that matched. Of a long text, only the
// part with most of the words.
export function excerpt(text: string, words: string[]): Piece[] {
  const matches = matchesIn(text, words)
  const [ from, to ] = text.length > LENGTH ? bestPart(text, words, matches) : [ 0, text.length ]

  const pieces: Piece[] = [ { text: from > 0 ? "…" : "", match: false } ]
  let position = from
  for (const { start, end } of joined(matches.filter(({ start, end }) => start >= from && end <= to))) {
    pieces.push({ text: text.slice(position, start), match: false }, { text: text.slice(start, end), match: true })
    position = end
  }
  pieces.push({ text: text.slice(position, to) + (to < text.length ? "…" : ""), match: false })
  return pieces.filter(({ text }) => text)
}

function matchesIn(text: string, words: string[]): Match[] {
  const folded = fold(text)
  const place = places(text, folded)
  const matches: Match[] = []
  for (const word of words) {
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      // One or two letters are everywhere. Only the ones that start a word are
      // marked, which is what matters while the rest of it is typed.
      if (word.length < 3 && /[\p{L}\p{N}]/u.test(folded[at - 1] ?? "")) continue
      matches.push({ word, start: place(at)[0], end: place(at + word.length - 1)[1] })
    }
  }
  return matches.sort((a, b) => a.start - b.start)
}

// Letters, digits and punctuation that take one place, with accents or not.
const SIMPLE = /^[ -\u024f\u2010-\u2027]*$/
const characters = new Intl.Segmenter("pt-BR", { granularity: "grapheme" })

// Finds where a character of the folded text is in the original. An emoji or a
// letter with a separate accent takes several places and is never cut in half.
function places(text: string, folded: string): (at: number) => [ number, number ] {
  if (folded.length === text.length && SIMPLE.test(text)) return (at) => [ at, at + 1 ]
  const all: [ number, number ][] = []
  for (const { segment, index } of characters.segment(text)) {
    for (let i = fold(segment).length; i > 0; i -= 1) all.push([ index, index + segment.length ])
  }
  return (at) => all[at]!
}

function joined(matches: Match[]): { start: number, end: number }[] {
  const ranges: { start: number, end: number }[] = []
  for (const { start, end } of matches) {
    const last = ranges.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else ranges.push({ start, end })
  }
  return ranges
}

function bestPart(text: string, words: string[], matches: Match[]): [ number, number ] {
  let [ best, most ] = [ 0, 0 ]
  for (const { start } of matches) {
    const near = matches.filter((match) => match.start >= start && match.end <= start + LENGTH - BEFORE)
    const found = new Set(near.map(({ word }) => word)).size
    if (found > most) [ best, most ] = [ start, found ]
    if (most === words.length) break
  }
  const from = cut(text, Math.min(best - BEFORE, text.length - LENGTH))
  return [ text[from] === " " ? from + 1 : from, cut(text, from + LENGTH) ]
}

// The end of the word at a position, or of the character in very long words.
function cut(text: string, position: number): number {
  if (position <= 0) return 0
  if (position >= text.length) return text.length
  const space = text.indexOf(" ", position)
  const end = space < 0 ? text.length : space
  return end < position + 20 ? end : characters.segment(text).containing(position)!.index
}
