import { expect, test } from "vitest"
import { Refused, Unreachable } from "../src/lib/api"
import type { Attachment } from "../src/lib/db"
import { LARGEST, Uploads, type Put } from "../src/lib/uploads.svelte"

const photo = (name: string, bytes = 3) => new File([ "x".repeat(bytes) ], name, { type: "image/jpeg" })
const sized = (name: string, size: number) => Object.defineProperty(photo(name), "size", { value: size })
const stored = (name: string) => ({ id: 1, kind: "photo", name }) as Attachment
const settled = () => new Promise((resolve) => setTimeout(resolve))

// A server that answers when the test says so.
function server() {
  const asked: { name: string, answer: () => void, fail: (error: Error) => void, report: (part: number) => void, signal: AbortSignal }[] = []
  const removed: string[] = []
  const pauses: number[] = []
  const put: Put = ({ name }, report, signal) => new Promise((resolve, reject) => {
    asked.push({ name, answer: () => resolve(stored(name)), fail: reject, report, signal })
    signal.addEventListener("abort", () => reject(new Unreachable()))
  })
  let changes = 0
  const uploads = new Uploads(() => { changes += 1 }, put, async (key) => { removed.push(key) }, async (time) => { pauses.push(time) })
  return { uploads, asked, removed, pauses, changes: () => changes, states: () => uploads.list.map(({ state }) => state) }
}

test("sends two at a time and keeps the order in which they were chosen", async () => {
  const { uploads, asked, states } = server()
  expect(uploads.add([ photo("a"), photo("b"), photo("c") ])).toBe("")
  expect(asked.map(({ name }) => name)).toEqual([ "a", "b" ])
  expect(states()).toEqual([ "going", "going", "waiting" ])

  asked[1]!.answer()
  await settled()
  expect(asked.map(({ name }) => name)).toEqual([ "a", "b", "c" ])
  asked[2]!.answer()
  asked[0]!.answer()
  await settled()
  expect(states()).toEqual([ "there", "there", "there" ])
  expect(uploads.list.map(({ name }) => name)).toEqual([ "a", "b", "c" ])
  expect(uploads.list[2]!.attachment).toEqual(stored("c"))
})

test("tries again by itself, with the same key, and then waits for him", async () => {
  const { uploads, asked, pauses, states } = server()
  uploads.add([ photo("a") ])
  const { key } = uploads.list[0]!
  for (let i = 0; i < 4; i += 1) {
    asked[i]!.report(0.5)
    asked[i]!.fail(new Unreachable())
    await settled()
  }
  expect(asked.length).toBe(4)
  expect(pauses).toEqual([ 1000, 3000, 8000 ])
  expect(states()).toEqual([ "failed" ])

  uploads.retry()
  expect(uploads.list[0]!.part).toBe(0)
  asked[4]!.answer()
  await settled()
  expect(states()).toEqual([ "there" ])
  expect(uploads.list[0]!.key).toBe(key)
})

test("doesn't insist when the server says no, and says why", async () => {
  const { uploads, asked, states } = server()
  uploads.add([ photo("a"), photo("b") ])
  asked[0]!.fail(new Refused(507, "no_space"))
  asked[1]!.fail(new Refused(500, "unknown"))
  await settled()
  expect(states()).toEqual([ "failed", "going" ])
  expect(uploads.list[0]!.problem).toMatch(/sem espaço/)
  expect(asked.length).toBe(3)
})

test("stops a removed file, gives its place to another and tells the server", async () => {
  const { uploads, asked, removed, pauses } = server()
  uploads.add([ photo("a"), photo("b"), photo("c") ])
  const [ a, , c ] = uploads.list
  uploads.remove(a!)
  await settled()
  expect(asked[0]!.signal.aborted).toBe(true)
  expect(uploads.list.map(({ name }) => name)).toEqual([ "b", "c" ])
  expect(asked.map(({ name }) => name)).toEqual([ "a", "b", "c" ])
  expect(removed).toEqual([ a!.key ])
  expect(pauses).toEqual([])

  asked[2]!.answer()
  await settled()
  uploads.remove(c!)
  expect(removed).toEqual([ a!.key, c!.key ])
})

test("refuses what is too large, empty or too much, in plain words", () => {
  const { uploads } = server()
  expect(uploads.add([ sized("filme.mov", LARGEST + 1), photo("a") ])).toBe("filme.mov tem mais de 100 MB e ficou de fora.")
  expect(uploads.add([ sized("b", 0), sized("c", 0) ])).toBe("b e c estão vazios e ficaram de fora.")
  expect(uploads.add(Array.from({ length: 12 }, (_, i) => photo(`${i}`)))).toBe("Cabem 10 arquivos em cada mensagem, e 3 ficaram de fora.")
  expect(uploads.list.map(({ name }) => name)).toEqual([ "a", "0", "1", "2", "3", "4", "5", "6", "7", "8" ])
})

test("forgets what was sent, and keeps what he chose meanwhile", async () => {
  const { uploads, asked, removed } = server()
  uploads.add([ photo("a") ])
  asked[0]!.answer()
  await settled()
  const sent = uploads.list
  uploads.add([ photo("b") ])
  uploads.sent(sent)
  expect(uploads.list.map(({ name }) => name)).toEqual([ "b" ])
  expect(removed).toEqual([])
})

test("sends again what the server deleted, except files it doesn't have anymore", async () => {
  const { uploads, asked, states } = server()
  uploads.restore([ { key: "old", attachment: stored("antiga") } ])
  uploads.add([ photo("a") ])
  asked[0]!.answer()
  await settled()
  expect(states()).toEqual([ "there", "there" ])

  uploads.missing()
  expect(states()).toEqual([ "failed", "going" ])
  uploads.retry()
  expect(states()).toEqual([ "failed", "going" ])
})

test("says when something worth keeping changed", async () => {
  const { uploads, asked, changes } = server()
  uploads.add([ photo("a") ])
  expect(changes()).toBe(1)
  asked[0]!.answer()
  await settled()
  expect(changes()).toBe(2)
  uploads.remove(uploads.list[0]!)
  expect(changes()).toBe(3)
})
