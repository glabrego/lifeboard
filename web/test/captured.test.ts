import { expect, test } from "vitest"
import { outcome, same, type Attempt } from "../src/lib/captured"
import type { Message, Question } from "../src/lib/db"

const message = (id: number, more: Partial<Message> = {}): Message =>
  ({ id, channel_id: 1, author: "assistant", text: `Resposta ${id}`, state: "done", speech: null, intent: null, sent_at: "2026-01-01T12:00:00Z", questions: [], attachments: [], ...more })
const his = (id: number, more: Partial<Message> = {}) => message(id, { author: "owner", state: "delivered", intent: "task", text: "Regar as plantas", ...more })
const question = (more: Partial<Question> = {}): Question => ({ id: 1, open: true, text: null, outcome: null, result: null, options: [], ...more })
const CREATED = "**Tarefa criada**\n\nRegar as plantas · Casa · sexta, 01/01"

test("waits for the end of the answer", () => {
  expect(outcome(10, [ his(10) ], false)).toBeNull()
  expect(outcome(10, [ message(9), his(10) ], false)).toBeNull()
  expect(outcome(10, [ his(10), message(11, { state: "writing" }) ], false)).toBeNull()
  // It can say something before it is done.
  expect(outcome(10, [ his(10), message(11, { text: "Vou anotar." }) ], true)).toBeNull()
  // His message may not have come to this device yet.
  expect(outcome(10, [], false)).toBeNull()
})

test("has the first line as the title, and the rest in one line", () => {
  expect(outcome(10, [ message(12, { text: CREATED }), his(10), message(11, { text: "Vou anotar." }) ], false))
    .toEqual({ stage: "done", made: true, message: 12, title: "Tarefa criada", detail: "Regar as plantas · Casa · sexta, 01/01" })
  expect(outcome(10, [ his(10), message(11, { text: "Criei em **Casa**.\n- Uma\n- Outra" }) ], false))
    .toEqual({ stage: "done", made: false, message: 11, title: "Criei em Casa.", detail: "Uma Outra" })
  expect(outcome(10, [ his(10), message(11, { text: "**Tarefa criada**\n\nSenha ||1234||" }) ], false)).toMatchObject({ detail: "Senha ▒▒▒" })
})

test("doesn't take what was said about something else", () => {
  // The one before it is still being answered.
  expect(outcome(10, [ his(10, { state: "waiting" }), message(11) ], false)).toBeNull()
  expect(outcome(10, [ his(10), message(11), message(13) ], false, 11)).toMatchObject({ message: 13 })
  expect(outcome(10, [ his(10), message(11) ], false, 11)).toBeNull()
})

test("shows a question with buttons while the assistant waits for him", () => {
  const asked = message(11, { text: "Em qual **projeto**?", questions: [ question() ] })
  expect(outcome(10, [ his(10), asked ], true)).toEqual({ stage: "asking", message: 11, title: "Em qual projeto?", detail: "" })
  expect(outcome(10, [ his(10), { ...asked, questions: [ question({ open: false }) ] } ], true)).toBeNull()
  // A suggestion isn't waiting for anything.
  expect(outcome(10, [ his(10), message(11, { text: CREATED, questions: [ question({ text: "Avisar na véspera" }) ] }) ], false)).toMatchObject({ stage: "done" })
})

test("knows when a try is the same message as the one before", () => {
  const tried: Attempt = { key: "a", to: "task", text: "Regar", files: [ 1, 2 ], after: 5 }
  expect(same(tried, { ...tried, after: 9 })).toBe(true)
  for (const change of [ { to: "event" }, { text: "Regar já" }, { files: [ 1 ] }, { files: [ 2, 1 ] } ]) expect(same(tried, { ...tried, ...change })).toBe(false)
})
