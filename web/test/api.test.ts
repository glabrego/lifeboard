import { afterEach, expect, test, vi } from "vitest"
import { explain, Refused, send, Unreachable } from "../src/lib/api"

const answer = (status: number, body: unknown) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status })))

afterEach(() => vi.unstubAllGlobals())

test("says it comes from Lifeboard's own page", async () => {
  answer(200, { id: 1 })
  expect(await send("PATCH", "/api/v1/things/1", { title: "Oi" })).toEqual({ id: 1 })
  const [ path, options ] = vi.mocked(fetch).mock.calls[0]!
  expect(path).toBe("/api/v1/things/1")
  expect(options).toMatchObject({ method: "PATCH", body: '{"title":"Oi"}', headers: { "X-Lifeboard": "1", "Content-Type": "application/json" } })
})

test("accepts an empty answer", async () => {
  answer(204, undefined)
  expect(await send("DELETE", "/api/v1/things/1")).toBeNull()
})

test("tells a refusal from a server that can't be reached", async () => {
  answer(409, { error: "changed_in_vault" })
  await expect(send("POST", "/")).rejects.toMatchObject({ status: 409, reason: "changed_in_vault" })
  answer(502, undefined)
  await expect(send("POST", "/")).rejects.toBeInstanceOf(Unreachable)
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Load failed") }))
  await expect(send("POST", "/")).rejects.toBeInstanceOf(Unreachable)
})

test("explains what happened", () => {
  expect(explain(new Unreachable())).toMatch(/Sem conexão/)
  expect(explain(new Refused(403, "forbidden"))).toMatch(/permissão/)
  expect(explain(new Refused(500, "unknown"))).toMatch(/Tente de novo/)
})
