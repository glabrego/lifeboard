import { dayAndYear, isoDate } from "./dates"
import type { Channel, Message } from "./db"
import { parseBlocks, plain } from "./markdown"

export const conversationPath = (id: number) => `/conversas/${id}`

const inOrder = (a: Message, b: Message) => a.id - b.id
export const ordered = (messages: Message[] = []) => messages.toSorted(inOrder)

// What arrived after he last saw the channel.
export const unread = ({ read_at }: Channel, messages: Message[] = []): number =>
  messages.filter(({ author, sent_at }) => author === "assistant" && (!read_at || sent_at > read_at)).length

export const clock = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })

// "09:14" today, and then "ontem" or the date.
export function when(iso: string, today: string): string {
  const date = isoDate(new Date(iso))
  return date === today ? clock(iso) : dayName(date, today)
}

export function dayName(date: string, today: string): string {
  if (date === today) return "hoje"
  const yesterday = new Date(`${today}T12:00`)
  yesterday.setDate(yesterday.getDate() - 1)
  return date === isoDate(yesterday) ? "ontem" : dayAndYear(date, today)
}

// The words of a message in one line, for the list and the search.
export function oneLine(text: string, growing = false): string {
  return parseBlocks(text, growing).map((block) =>
    "code" in block ? block.code : plain("item" in block ? block.item : "quote" in block ? block.quote : block.text)).join(" ").replace(/\s+/g, " ").trim()
}

export interface DayOfMessages { date: string, messages: Message[] }

export function byDay(messages: Message[]): DayOfMessages[] {
  return [ ...Map.groupBy(messages, ({ sent_at }) => isoDate(new Date(sent_at))) ].map(([ date, messages ]) => ({ date, messages }))
}

// What he was writing stays on this device until it is sent, together with the
// key that keeps a message from being sent twice.
export interface Draft { text: string, key: string }
const place = (channel: number) => `lifeboard-draft-${channel}`

export function readDraft(channel: number, storage: Storage = localStorage): Draft {
  try {
    const draft = JSON.parse(storage.getItem(place(channel)) ?? "")
    if (typeof draft.text === "string" && draft.key) return draft
  } catch { /* There is none. */ }
  return { text: "", key: crypto.randomUUID() }
}

export function keepDraft(channel: number, draft: Draft, storage: Storage = localStorage) {
  if (draft.text) storage.setItem(place(channel), JSON.stringify(draft))
  else storage.removeItem(place(channel))
}
