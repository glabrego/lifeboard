import { expect, test } from "vitest"
import type { Message, Question } from "../src/lib/db"
import { alike, inWords, stage, suggestionsOf, whatWasDone, type Suggestion } from "../src/lib/suggestions"

const option = (id: number, chosen = false) => ({ id, label: `Opção ${id}`, style: null, chosen })
const question = (more: Partial<Question> = {}) =>
  ({ id: 1, open: true, text: "**Pagar a água.** Cria a tarefa.", outcome: null, result: null, options: [ option(1) ], ...more }) as Suggestion
const tapped = { open: false, options: [ option(1, true) ] }

test("says what goes on with a suggestion", () => {
  expect(stage(question())).toBe("open")
  expect(stage(question(tapped))).toBe("doing")
  expect(stage(question({ ...tapped, outcome: "running" }))).toBe("doing")
  expect(stage(question({ ...tapped, outcome: "done" }))).toBe("done")
  expect(stage(question({ outcome: "failed", result: "A nota mudou." }))).toBe("failed")
  expect(stage(question({ open: false }))).toBe("over")
  expect(stage(question({ open: false, outcome: "failed", result: "A nota mudou." }))).toBe("over")
  // He did it in another place, without a tap here.
  expect(stage(question({ open: false, outcome: "done" }))).toBe("done")
})

test("says what was done, with the label when there is no result", () => {
  expect(whatWasDone(question({ ...tapped, result: "Tarefa criada" }))).toBe("Tarefa criada")
  expect(whatWasDone(question(tapped))).toBe("Opção 1")
  expect(whatWasDone(question({ options: [ option(1), option(2, true) ] }))).toBe("Opção 2")
  expect(whatWasDone(question({ options: [ option(1) ] }))).toBe("Opção 1")
  // Nobody knows which one.
  expect(whatWasDone(question({ options: [ option(1), option(2) ] }))).toBe("Feito")
})

test("knows when there is news about a suggestion", () => {
  expect(alike(question(), question())).toBe(true)
  for (const news of [ tapped, { outcome: "failed" as const }, { result: "A nota mudou." } ]) expect(alike(question(), question(news))).toBe(false)
})

test("a question without a text of its own isn't a suggestion", () => {
  expect(suggestionsOf({ questions: [ question({ text: null }), question({ id: 2 }) ] } as Message).map(({ id }) => id)).toEqual([ 2 ])
})

test("writes a suggestion in one line, without what is covered", () => {
  expect(inWords(question())).toBe("Pagar a água. Cria a tarefa.")
  // It is one paragraph on the screen, so this is covered there too.
  expect(inWords(question({ text: "Quem é? ||Sirius\nBlack||" }))).toBe("Quem é? ▒▒▒")
})
