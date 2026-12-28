import { readFileSync } from "node:fs"
import { expect, test } from "vitest"
import { oneLine } from "../src/lib/conversations"
import type { Message, Question } from "../src/lib/db"
import { canBeSpoken, minutes } from "../src/lib/voices"

const answer = (text: string, more: Partial<Message> = {}) =>
  ({ author: "assistant", state: "done", text, questions: [], ...more }) as unknown as Message

test("only offers to speak an answer that is ready and has words", () => {
  expect(canBeSpoken(answer("Faltam **84 páginas**."))).toBe(true)
  expect(canBeSpoken(answer("Faltam", { state: "writing" }))).toBe(false)
  expect(canBeSpoken(answer("Faltam", { author: "owner" }))).toBe(false)
  expect(canBeSpoken(answer("Posso?", { questions: [ { text: null } as Question ] }))).toBe(false)
  expect(canBeSpoken(answer("  "))).toBe(false)
  expect(canBeSpoken(answer("||Sirius||"))).toBe(false)
})

test("counts what would be heard, without the signs and what is covered", () => {
  expect(canBeSpoken(answer("a".repeat(10_000)))).toBe(true)
  expect(canBeSpoken(answer("a".repeat(10_001)))).toBe(false)
  expect(canBeSpoken(answer(`**${"a".repeat(9_990)}** [b](https://example.com/uma-pagina)`))).toBe(true)
  expect(canBeSpoken(answer(`||${"a".repeat(20_000)}|| Pronto`))).toBe(true)
})

test("leaves nothing of what is covered, not even the cover", () => {
  const texts: [ string, string ][] = JSON.parse(readFileSync("test/fixtures/spoilers.json", "utf8"))
  for (const [ text, line ] of texts) expect(oneLine(text, false, ""), text).toBe(line.replaceAll("▒▒▒", "").replace(/\s+/g, " ").trim())
})

test("says a length in minutes and seconds", () => {
  expect([ 0, 6.9, 65, 600 ].map(minutes)).toEqual([ "0:00", "0:06", "1:05", "10:00" ])
})
