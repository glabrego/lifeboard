import { expect, test } from "vitest"
import type { Attachment, Calendar, Card, Channel, Entry, Message, Question } from "../src/lib/db"
import { withEdits } from "../src/lib/events"
import type { LogDay } from "../src/lib/log"
import { countByType, eventItems, excerpt, find, fold, index, logItems, messageItems, taskItems, words, type Item } from "../src/lib/search"
import type { ProjectTask } from "../src/lib/tasks"

const TODAY = "2030-01-10"
const entry = (id: number, text: string, rest: Partial<Entry> = {}) => ({ id, time: "08:00", text, tags: [], cards: [], ...rest }) as unknown as Entry
const day = (date: string, ...entries: Entry[]) => ({ date, entries }) as LogDay
const task = (id: number, text: string, rest: Partial<ProjectTask> = {}) =>
  ({ id, text, description: null, status: "open", due_on: null, done_on: null, project: { name: "Casa", archived: false }, ...rest }) as ProjectTask

const search = (items: Item[], query: string) => find(index(items), words(query)).map(({ id }) => id)
const log = (...texts: string[]) => logItems([ day(TODAY, ...texts.map((text, i) => entry(i, text))) ], TODAY)
// What matched comes between brackets.
const marked = (text: string, query: string) =>
  excerpt(text, words(query)).map(({ text, match }) => match ? `[${text}]` : text).join("")

test("ignores accents and case, on both sides", () => {
  expect(search(log("Pão de queijo na AVÓ"), "PAO avo")).toEqual([ 0 ])
  expect(search(log("Pao de queijo na avo"), "pão avó")).toEqual([ 0 ])
  // The same letters, written with a separate accent.
  expect(search(log("Pa\u0303o"), "p\u00e3o")).toEqual([ 0 ])
  expect(fold("Ação À TOA")).toBe("acao a toa")
})

test("finds all the words, in any order and inside other words", () => {
  const items = log("Fui na padaria com o Fulano", "Fulano foi embora", "Padarias")
  expect(search(items, "fulano pada")).toEqual([ 0 ])
  expect(search(items, "  padaria ")).toEqual([ 2, 0 ])
  expect(search(items, "fulano cinema")).toEqual([])
})

test("finds nothing without words", () => {
  expect(search(log("Um", "Dois"), "  ")).toEqual([])
  expect(search(log("Um", "Dois"), "\u0301")).toEqual([])
})

test("searches the text as it is shown, without Markdown", () => {
  const items = log("Com [[Fulano de Tal|o Fulano]] na **pa**daria, [mapa](https://example.com/rota):\n\t- `ls -la`\n```bash\necho oi\n```")
  expect(items[0]!.texts).toEqual([ "Com o Fulano na padaria, mapa: ls -la echo oi" ])
  expect([ "fulano padaria", "ls -la", "echo" ].map((query) => search(items, query))).toEqual([ [ 0 ], [ 0 ], [ 0 ] ])
  expect([ "tal", "example", "[[", "bash", "**" ].flatMap((query) => search(items, query))).toEqual([])
})

test("doesn't find what is covered, nor shows it", () => {
  const message = (id: number, text: string, state: Message["state"] = "done") => ({ id, channel_id: 1, author: "assistant", text, state, sent_at: `${TODAY}T12:00:00.000Z`, questions: [] as Question[], attachments: [] as Attachment[] }) as Message
  const items = [
    ...messageItems([ message(1, "Quem é? ||Sirius||"), message(2, "Quem é? ||Sirius", "writing") ], [ { id: 1, name: "Notas" } as Channel ], TODAY),
    ...taskItems([ task(3, "Quem é? ||Sirius|| #casa") ], TODAY, "vault"), ...logItems([ day(TODAY, entry(4, "Quem é? ||Sirius||")) ], TODAY)
  ]
  expect(items.map(({ texts }) => texts)).toEqual(Array(4).fill([ "Quem é? ▒▒▒" ]))
  expect(search(items, "sirius")).toEqual([])
  expect(search(items, "quem")).toHaveLength(4)
})

test("searches the cards and tags of an entry", () => {
  const card = { title: "Padaria de *Papel*", subtitle: "Rua Um, 1", note: "Pão a [R$ 5](https://example.com)", images: [] } as unknown as Card
  const items = logItems([ day(TODAY, entry(1, "Fui comer #log/cafe #til", { tags: [ "cafe" ], cards: [ card ] })) ], TODAY)
  expect(items[0]).toMatchObject({ texts: [ "Fui comer #til", "Padaria de Papel · Rua Um, 1 · Pão a R$ 5" ], name: "café" })
  expect([ "papel", "rua um", "r$ 5", "café", "#til comer papel" ].map((query) => search(items, query))).toEqual(Array(5).fill([ 1 ]))
})

test("an entry with only a card shows the card", () => {
  const card = { title: "Rota", subtitle: null, note: null } as Card
  expect(logItems([ day(TODAY, entry(1, "", { cards: [ card ] })) ], TODAY)[0]!.texts).toEqual([ "Rota" ])
})

test("searches the text, the description and the project of tasks", () => {
  const items = taskItems([ task(1, "Ligar para o **Fulano** #casa", { description: "Só de manhã.\n- Levar a medida" }) ], TODAY, "vault")
  expect(items[0]!.texts).toEqual([ "Ligar para o Fulano", "Só de manhã. Levar a medida" ])
  expect([ "fulano", "medida manha", "casa ligar" ].map((query) => search(items, query))).toEqual([ [ 1 ], [ 1 ], [ 1 ] ])
  expect(search(items, "#casa")).toEqual([])
})

test("says when, and the year only when it isn't this one", () => {
  const items = logItems([ day("2029-12-30", entry(1, "a")), day("2030-01-02", entry(2, "b", { time: null })) ], TODAY)
  expect(items.map(({ about, href }) => [ about, href ])).toEqual([
    [ "qua, 02/01", "/dias/2030-01-02#entry-2" ], [ "dom, 30/12/2029, 08:00", "/dias/2029-12-30#entry-1" ]
  ])
  expect(log("a")[0]!.href).toBe("/#entry-0")
})

test("says the state of tasks, and opens their note", () => {
  const items = taskItems([
    task(1, "a", { due_on: "2030-01-12" }), task(2, "b"), task(3, "c", { status: "done", due_on: "2030-01-01", done_on: "2029-12-30" }),
    task(4, "d", { status: "done" }), task(5, "e", { status: "cancelled", due_on: "2030-01-02" })
  ], TODAY, "meu vault")
  expect(items.map(({ about }) => about)).toEqual([
    "Tarefa aberta, para sáb, 12/01", "Tarefa aberta", "Tarefa concluída em dom, 30/12/2029", "Tarefa concluída", "Tarefa cancelada, era para qua, 02/01"
  ])
  expect(items[0]!.href).toBe("obsidian://open?vault=meu%20vault&file=Casa")
})

test("what is still to be done comes first, then the latest", () => {
  const items = [
    ...logItems([ day("2029-12-30", entry(1, "x")), day("2030-01-02", entry(2, "x"), entry(3, "x")) ], TODAY),
    ...taskItems([
      task(4, "x", { status: "done" }), task(5, "x", { status: "done", done_on: "2030-01-01" }), task(6, "x"),
      task(7, "x", { due_on: "2030-02-01" }), task(8, "x", { due_on: "2030-01-05" }),
      task(9, "x", { due_on: "2029-12-31", project: { name: "Antigo", archived: true } as ProjectTask["project"] })
    ], TODAY, "vault")
  ]
  expect(search(items, "x")).toEqual([ 8, 7, 6, 3, 2, 5, 9, 1, 4 ])
})

test("counts each type", () => {
  const items = [ ...log("casa", "rua"), ...taskItems([ task(1, "a"), task(2, "b") ], TODAY, "vault") ]
  expect(countByType(find(index(items), words("casa")))).toEqual({ log: 1, tasks: 2, events: 0, messages: 0 })
  expect(countByType([])).toEqual({ log: 0, tasks: 0, events: 0, messages: 0 })
})

test("searches events, and a series only once", () => {
  const calendars: Calendar[] = [ { id: 1, name: "Pessoal", kind: "details", counts: true }, { id: 2, name: "Oficina", kind: "busy", counts: true } ]
  const event = (id: number, calendar_id: number, series_id: string, date: string, title: string | null = null) => ({
    id, calendar_id, series_id, external_id: series_id === "one" ? "one" : `${series_id}_${date.replaceAll("-", "")}T120000Z`,
    title, location: title && "Rua Um, 1", starts_at: `${date}T12:00:00Z`, ends_at: `${date}T13:00:00Z`, all_day: false
  })
  const edit = (id: number, external_id: string | null, title: string) => ({ id, calendar_id: 2, series_id: "weekly", external_id, title, location: null, note: null })
  const events = withEdits([
    event(1, 1, "one", "2030-01-08", "Dentista"),
    ...[ "2029-12-27", "2030-01-03", "2030-01-10", "2030-01-17", "2030-01-24" ].map((date, i) => event(10 + i, 2, "weekly", date)),
    event(20, 2, "unnamed", "2030-01-11")
  ], calendars, [ edit(1, null, "Reunião do ateliê"), edit(2, "weekly_20300117T120000Z", "Reunião de cerâmica") ])
  const items = eventItems(events, TODAY)

  expect(search(items, "reuniao")).toEqual([ 12, 13 ])
  expect(search(items, "dentista rua")).toEqual([ 1 ])
  expect(search(items, "ocupado")).toEqual([])
  expect(items.find(({ id }) => id === 12)).toMatchObject({ ahead: true, name: "Oficina", href: "/compromissos/12", about: expect.stringMatching(/^Compromisso em qui, 10\/01, \d\d:00, se repete$/) })
  // After the last one, it is still found.
  expect(search(eventItems(events, "2030-03-01"), "atelie")).toEqual([ 14 ])
})

test("marks what matched as it was written", () => {
  expect(marked("Pão e PÃO", "pao")).toBe("[Pão] e [PÃO]")
  expect(marked("São Paulo", "aulo são")).toBe("[São] P[aulo]")
  expect(marked("cafeteria", "cafe feter")).toBe("[cafeter]ia")
  expect(marked("nada", "pao")).toBe("nada")
  expect(marked("nada", "")).toBe("nada")
})

test("marks one or two letters only where they start a word", () => {
  expect(marked("Fui à avó, casa", "a")).toBe("Fui [à] [a]vó, casa")
  expect(marked("Ainda da comida", "da")).toBe("Ainda [da] comida")
  expect(search(log("casa"), "a")).toEqual([ 0 ])
})

test("marks whole characters, however they are written", () => {
  expect(marked("um pa\u0303o bom", "pao bom")).toBe("um [pa\u0303o] [bom]")
  expect(marked("um pa\u0303o bom", "pa")).toBe("um [pa\u0303]o bom")
  expect(marked("🚴🏽‍♀️ até a avó 👍🏽!", "avo")).toBe("🚴🏽‍♀️ até a [avó] 👍🏽!")
  expect(marked("Bom 👍🏽!", "👍")).toBe("Bom [👍🏽]!")
  expect(marked("Lixo ♻️ hoje", "♻️ hoje")).toBe("Lixo [♻️] [hoje]")
  expect(marked("İstanbul e café", "cafe")).toBe("İstanbul e [café]")
})

test("shows the part of a long text that matched", () => {
  const long = `${"antes ".repeat(60)}o pão da avó ${"depois ".repeat(60)}`.trim()
  const shown = marked(long, "avo pao")
  expect(shown).toMatch(/^…antes .*antes o \[pão\] da \[avó\] depois .* depois…$/)
  expect(shown.length).toBeLessThan(200)

  // The place where most words are together, not the first one.
  expect(marked(`pão ${"antes ".repeat(60)}pão da avó`, "pao avo")).toMatch(/^…antes .* \[pão\] da \[avó\]$/)
  expect(marked(long, "")).toMatch(/^antes .*antes…$/)
  expect(marked("curto", "")).toBe("curto")
  // It doesn't cut the last word to save a few letters.
  expect(marked(`${"a".repeat(175)} palavra`, "")).toMatch(/ palavra$/)
})

test("cuts a long text without spaces between whole characters", () => {
  const shown = marked(`${"👍🏽".repeat(100)}fim${"👍🏽".repeat(100)}`, "fim")
  expect(shown).toContain("[fim]")
  expect(shown.replace(/👍🏽|…|\[fim\]/gu, "")).toBe("")
})

test("finds the files of a message by their names, and shows what it has", () => {
  const file = (kind: string, name: string) => ({ kind, name }) as Attachment
  const message = (id: number, text: string, ...attachments: Attachment[]) =>
    ({ id, channel_id: 1, author: "owner", text, sent_at: `${TODAY}T12:00:00Z`, questions: [] as Question[], attachments }) as Message
  const items = messageItems([
    message(1, "", file("photo", "IMG_1.jpeg")), message(2, "Para ler", file("file", "roteiro.pdf")), message(3, "", file("file", "lista.txt"))
  ], [], TODAY)
  expect(search(items, "foto")).toEqual([ 1 ])
  expect(search(items, "roteiro")).toEqual([ 2 ])
  expect(items.map(({ texts }) => texts)).toEqual([ [ "lista.txt" ], [ "Para ler", "roteiro.pdf" ], [ "Foto", "IMG_1.jpeg" ] ])
})

test("finds a voice by what was said, and never by the name of its file", () => {
  const voice = (id: number, author: string, text: string, transcript: string | null) =>
    ({ id, channel_id: 1, author, text, state: "done", sent_at: `${TODAY}T12:00:00Z`, questions: [] as Question[], attachments: [ { kind: "voice", name: "audio.m4a", transcript } ] }) as unknown as Message
  const items = messageItems([ voice(1, "owner", "", "Li vinte páginas"), voice(2, "owner", "", null), voice(3, "assistant", "Anotei", null) ], [], TODAY)
  expect(items.map(({ texts }) => texts)).toEqual([ [ "Anotei" ], [ "Áudio" ], [ "Li vinte páginas" ] ])
  expect(search(items, "vinte paginas")).toEqual([ 1 ])
})

test("finds every suggestion of a message, and not what is covered in them", () => {
  const questions = [ { text: "**Pagar a água.** Cria a tarefa." }, { text: "Entrar na conta. Senha: ||segredo||" }, { text: null } ] as Question[]
  const message = (id: number, text: string) => ({ id, channel_id: 1, author: "assistant", text, state: "done", sent_at: `${TODAY}T12:00:00Z`, questions, attachments: [] as Attachment[] }) as Message
  const items = messageItems([ message(1, "E-mails"), message(2, "") ], [], TODAY)
  const texts = [ "Pagar a água. Cria a tarefa.", "Entrar na conta. Senha: ▒▒▒" ]
  expect(items.map(({ texts }) => texts)).toEqual([ texts, [ "E-mails", ...texts ] ])
  expect([ "agua", "entrar conta", "e-mails", "segredo" ].map((query) => search(items, query))).toEqual([ [ 2, 1 ], [ 2, 1 ], [ 1 ], [] ])
})

test("finds a temporary conversation by its name, and says that it is one", () => {
  const channels = [ { id: 1, name: "Notas", kind: "channel" }, { id: 2, name: "Como regar uma samambaia", kind: "temporary" } ] as Channel[]
  const message = (id: number, channel_id: number) => ({ id, channel_id, author: "assistant", text: "Uma vez por semana", state: "done", sent_at: `${TODAY}T15:00:00Z`, questions: [] as Question[], attachments: [] as Attachment[] }) as unknown as Message
  const items = messageItems([ message(1, 1), message(2, 2) ], channels, TODAY)
  expect(search(items, "semana")).toEqual([ 2, 1 ])
  expect(search(items, "samambaia")).toEqual([ 2 ])
  expect(items.map(({ about }) => about.includes("conversa temporária"))).toEqual([ true, false ])
})
