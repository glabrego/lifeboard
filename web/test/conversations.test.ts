import { readFileSync } from "node:fs"
import { beforeEach, expect, test } from "vitest"
import { byDay, dayName, inGroups, keepDraft, leaving, losses, oneLine, ordered, readDraft, said, unread, when } from "../src/lib/conversations"
import type { Attachment, Channel, Message, Question } from "../src/lib/db"

const at = (day: number, hour: number) => new Date(2030, 0, day, hour).toISOString()
const message = (id: number, sent_at: string, more: Partial<Message> = {}): Message =>
  ({ id, channel_id: 1, author: "assistant", text: "Oi", state: "done", speech: null, intent: null, sent_at, questions: [], attachments: [], ...more })
const channel = (read_at: string | null) => ({ id: 1, name: "Notas", position: 1, read_at, working: false }) as Channel

const kept = new Map<string, string>()
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) }, removeItem: (key: string) => { kept.delete(key) } } as unknown as Storage
beforeEach(() => kept.clear())

test("counts only what the assistant wrote after he last looked", () => {
  const messages = [ message(1, at(10, 8)), message(2, at(10, 10)), message(3, at(10, 11), { author: "owner" }) ]
  expect(unread(channel(null), messages)).toBe(2)
  expect(unread(channel(at(10, 9)), messages)).toBe(1)
  expect(unread(channel(at(10, 12)), messages)).toBe(0)
  expect(unread(channel(null))).toBe(0)
})

test("says when, from the time to the date", () => {
  expect(when(at(10, 9), "2030-01-10")).toBe("09:00")
  expect(when(at(9, 9), "2030-01-10")).toBe("ontem")
  expect(when(at(2, 9), "2030-01-10")).toBe("qua, 02/01")
  expect(dayName("2029-12-31", "2030-01-01")).toBe("ontem")
})

test("puts the messages in order and in days", () => {
  const days = byDay(ordered([ message(3, at(11, 8)), message(1, at(10, 8)), message(2, at(10, 9)) ]))
  expect(days.map(({ date, messages }) => [ date, messages.map(({ id }) => id) ])).toEqual([ [ "2030-01-10", [ 1, 2 ] ], [ "2030-01-11", [ 3 ] ] ])
})

test("shows a message in one line without Markdown", () => {
  expect(oneLine("**Pronto.** Veja:\n\n- [nota](https://example.com)\n- `código`")).toBe("Pronto. Veja: nota código")
})

test("says what a message has when there are no words", () => {
  const attachments = [ { kind: "photo", name: "IMG_1.jpeg" } as Attachment ]
  expect(said(message(1, at(10, 8), { text: "", attachments }))).toBe("Foto")
  expect(said(message(1, at(10, 8), { text: "**Olha**", attachments }))).toBe("Olha")
})

test("says what was heard in a voice of his, as he said it", () => {
  const voice = (transcript: string | null) => message(1, at(10, 8), { author: "owner", text: "", attachments: [ { kind: "voice", name: "audio.m4a", transcript } as Attachment ] })
  expect(said(voice("Anota **isto**,\n||por favor||"))).toBe("Anota **isto**, ||por favor||")
  expect(said(voice(null))).toBe("Áudio")
  expect(said(voice(""))).toBe("Áudio")
})

test("says the first suggestion of a message without a text of its own", () => {
  const questions = [ { text: null }, { text: "**Pagar a água.** Senha: ||1234||" }, { text: "Outra" } ] as Question[]
  const attachments = [ { kind: "photo", name: "IMG_1.jpeg" } as Attachment ]
  expect(said(message(1, at(10, 8), { text: "", questions, attachments }))).toBe("Pagar a água. Senha: ▒▒▒")
  expect(said(message(1, at(10, 8), { text: "E-mails", questions }))).toBe("E-mails")
})

// The notifications are tested with the same ones, in preview_test.rb.
test("never shows what is covered", () => {
  const texts: [ string, string ][] = JSON.parse(readFileSync("test/fixtures/spoilers.json", "utf8"))
  for (const [ text, line ] of texts) expect(oneLine(text), text).toBe(line)
  expect(oneLine("Quem é? ||Sirius", true)).toBe("Quem é? ▒▒▒")
})

test("keeps the draft and its key until it is sent", () => {
  const draft = readDraft(1, storage)
  expect(draft.text).toBe("")
  keepDraft(1, { ...draft, text: "Oi" }, storage)
  expect(readDraft(1, storage)).toEqual({ text: "Oi", key: draft.key, files: [] })
  expect(readDraft(2, storage).text).toBe("")
  keepDraft(1, { text: "", key: "x", files: [] }, storage)
  expect(readDraft(1, storage).key).not.toBe(draft.key)
  kept.set("lifeboard-draft-1", "damaged")
  expect(readDraft(1, storage).text).toBe("")
})

test("keeps the files of a draft, also without text, and reads drafts from before them", () => {
  const files = [ { key: "a", name: "IMG_1.jpeg", attachment: { id: 1 } as Attachment } ]
  keepDraft(1, { text: "", key: "x", files }, storage)
  expect(readDraft(1, storage)).toEqual({ text: "", key: "x", files })
  kept.set("lifeboard-draft-1", JSON.stringify({ text: "Oi", key: "y" }))
  expect(readDraft(1, storage)).toEqual({ text: "Oi", key: "y", files: [] })
})

test("says when a temporary conversation goes away, in whole days rounded up", () => {
  const sent = at(10, 9), minute = 60000, day = 24 * 60 * minute
  const after = (time: number) => leaving(sent, Date.parse(sent) + time)
  expect(after(0)).toBe("some em 7 dias")
  expect(after(minute)).toBe("some em 7 dias")
  expect(after(day - 1)).toBe("some em 7 dias")
  expect(after(day)).toBe("some em 6 dias")
  expect(after(6 * day - 1)).toBe("some em 2 dias")
  // The last 24 hours, and until the server deletes it.
  expect(after(6 * day)).toBe("some hoje")
  expect(after(7 * day)).toBe("some hoje")
  expect(after(8 * day)).toBe("some hoje")
  // The clock of the screen moves once in a minute, and can be behind the server's.
  expect(after(-minute)).toBe("some em 7 dias")
})

test("keeps the channels in their order, and the temporary ones by the latest message", () => {
  const temporary = (id: number) => ({ id, kind: "temporary" }) as Channel
  const channels = [ { id: 1, kind: "channel" }, temporary(2), { id: 3, kind: "channel" }, temporary(4), temporary(5) ] as Channel[]
  const messages = Map.groupBy([ message(1, at(9, 8), { channel_id: 1 }), message(2, at(10, 8), { channel_id: 4 }), message(3, at(11, 8), { channel_id: 3 }), message(4, at(12, 8), { channel_id: 2 }), message(5, at(11, 9), { channel_id: 5 }) ], ({ channel_id }) => channel_id)
  const { lasting, temporaries } = inGroups(channels, messages)
  expect(lasting.map(({ channel, last }) => [ channel.id, last?.id ])).toEqual([ [ 1, 1 ], [ 3, 3 ] ])
  expect(temporaries.map(({ channel, last }) => [ channel.id, last?.id ])).toEqual([ [ 2, 4 ], [ 5, 5 ], [ 4, 2 ] ])
})

test("says what is lost with a channel, in singular too", () => {
  const messages = (total: number, ...kinds: Attachment["kind"][]) => Array.from({ length: total }, (_, i) =>
    message(i, at(10, 8), { attachments: i ? [] : kinds.map((kind) => ({ kind }) as Attachment) }))
  const rest = "daqui e do histórico do Dobby. O que já virou nota, tarefa ou memória continua. Não dá para desfazer."
  expect(losses(messages(57, "photo", "file", "video"))).toBe(`As 57 mensagens e os 3 arquivos dele somem ${rest}`)
  expect(losses(messages(1200))).toBe(`As 1.200 mensagens dele somem ${rest}`)
  expect(losses(messages(2, "photo"))).toBe(`As 2 mensagens e o arquivo dele somem ${rest}`)
  expect(losses(messages(1, "photo"))).toBe(`A mensagem e o arquivo dele somem ${rest}`)
  expect(losses(messages(1))).toBe(`A mensagem dele some ${rest}`)
  // For him a voice is the message itself.
  expect(losses(messages(1, "voice"))).toBe(`A mensagem dele some ${rest}`)
  expect(losses([])).toBe("Ele ainda não tem mensagens. Não dá para desfazer.")
})
