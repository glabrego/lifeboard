import { expect, test, vi } from "vitest"
import { Refused, Unreachable } from "../src/lib/api"

vi.mock("../src/lib/lifeboard.svelte", () => ({ lifeboard: {} }))
const { reason } = await import("../src/lib/completion.svelte")

test("says why a task wasn't changed", () => {
  expect(reason(new Refused(409, "changed_in_vault"))).toMatch(/mudou no Obsidian, e nada foi alterado/)
  expect(reason(new Refused(422, "unsupported_recurrence"))).toMatch(/próxima data/)
})

test("leaves the rest to the usual explanations", () => {
  expect(reason(new Refused(403, "forbidden"))).toMatch(/não tem permissão/)
  expect(reason(new Refused(500, "unknown"))).toMatch(/Não deu certo/)
  expect(reason(new Unreachable())).toMatch(/Sem conexão/)
})
