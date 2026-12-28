import { dayAndYear, isoDate } from "./dates"
import type { Attachment, Channel, Message } from "./db"
import { describe, voiceOf } from "./files"
import { parseBlocks, plain } from "./markdown"
import { inWords, suggestionsOf } from "./suggestions"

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
export function oneLine(text: string, growing = false, cover?: string): string {
  return parseBlocks(text, growing).map((block) =>
    "code" in block ? block.code : plain("item" in block ? block.item : "quote" in block ? block.quote : block.text, cover)).join(" ").replace(/\s+/g, " ").trim()
}

// The same, or what it has when there are no words. What he said isn't Markdown.
export function said(message: Message): string {
  const [ first ] = suggestionsOf(message)
  const heard = voiceOf(message)?.transcript?.replace(/\s+/g, " ").trim()
  return oneLine(message.text, message.state === "writing") || heard || (first ? inWords(first) : describe(message.attachments))
}

export interface DayOfMessages { date: string, messages: Message[] }

export function byDay(messages: Message[]): DayOfMessages[] {
  return [ ...Map.groupBy(messages, ({ sent_at }) => isoDate(new Date(sent_at))) ].map(([ date, messages ]) => ({ date, messages }))
}

// What he was writing stays on this device until it is sent, together with the
// key that keeps a message from being sent twice. Of its files only what the server
// already has can be kept: the attachment is null for one that didn't get there.
export interface KeptFile { key: string, name: string, attachment: Attachment | null }
export interface KeptDraft { text: string, key: string, files: KeptFile[] }
const place = (channel: number) => `lifeboard-draft-${channel}`

export function readDraft(channel: number, storage: Storage = localStorage): KeptDraft {
  try {
    const draft = JSON.parse(storage.getItem(place(channel)) ?? "")
    if (typeof draft.text === "string" && draft.key) return { files: [], ...draft }
  } catch { /* There is none. */ }
  return { text: "", key: crypto.randomUUID(), files: [] }
}

export function keepDraft(channel: number, draft: KeptDraft, storage: Storage = localStorage) {
  if (draft.text || draft.files.length) storage.setItem(place(channel), JSON.stringify(draft))
  else storage.removeItem(place(channel))
}
