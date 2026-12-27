import { expect, test } from "vitest"
import { imageUrl, keepImages, type Progress } from "../src/lib/images"

// Only what keepImages uses of the browser's cache.
function fakeCache(...digests: string[]) {
  const paths = new Set(digests.map(imageUrl))
  return {
    paths,
    keys: async () => [ ...paths ].map((path) => ({ url: `https://lifeboard.test${path}` })),
    delete: async ({ url }: Request) => paths.delete(new URL(url).pathname),
    put: async (path: string) => { paths.add(path) }
  }
}

function keep(cache: ReturnType<typeof fakeCache>, digests: string[], get: (path: string) => Promise<Response>, cancelled = () => false) {
  const reports: Progress[] = []
  return keepImages(digests, cache as unknown as Cache, (progress) => reports.push(progress), cancelled, get).then(() => reports)
}

test("downloads only what is missing, in order, and removes what isn't used", async () => {
  const cache = fakeCache("a", "old")
  const asked: string[] = []
  const reports = await keep(cache, [ "b", "a", "c", "b" ], async (path) => { asked.push(path); return new Response("") })

  expect(asked).toEqual([ "b", "c" ].map(imageUrl))
  expect([ ...cache.paths ].sort()).toEqual([ "a", "b", "c" ].map(imageUrl))
  expect(reports[0]).toEqual({ total: 3, kept: 1 })
  expect(reports.at(-1)).toEqual({ total: 3, kept: 3 })
})

test("stops without a connection and continues next time", async () => {
  const cache = fakeCache()
  const digests = Array.from({ length: 20 }, (_, i) => `image${i}`)
  let answers = 6
  await keep(cache, digests, async () => { if (answers-- <= 0) throw new Error("offline"); return new Response("") })
  expect(cache.paths.size).toBe(6)

  const reports = await keep(cache, digests, async () => new Response(""))
  expect(reports[0]).toEqual({ total: 20, kept: 6 })
  expect(cache.paths.size).toBe(20)
})

test("skips an image the server no longer has, and stops when cancelled", async () => {
  const cache = fakeCache()
  await keep(cache, [ "gone", "b" ], async (path) => new Response("", { status: path.includes("gone") ? 404 : 200 }))
  expect([ ...cache.paths ]).toEqual([ imageUrl("b") ])

  await keep(cache, [ "b", "c" ], async () => new Response(""), () => true)
  expect(cache.paths.size).toBe(1)
})
