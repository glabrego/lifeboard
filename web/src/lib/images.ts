// The images of the log and the small copies of the photos of the conversations,
// kept on the device by their content: an address always has the same image. The
// service worker answers with them.
export const IMAGES = "lifeboard-images"
const PARALLEL = 4

export const imageUrl = (digest: string) => `/api/v1/images/${digest}.webp`

export interface Progress { total: number, kept: number }

// Downloads the images that are missing, in the order given, and removes the
// ones no longer used. Whatever fails is tried again next time.
export async function keepImages(
  digests: string[], cache: Cache, report: (progress: Progress) => void, cancelled: () => boolean,
  get: (path: string) => Promise<Response> = (path) => fetch(path)
): Promise<void> {
  const wanted = new Set(digests.map(imageUrl))
  const kept = new Set<string>()
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname
    if (wanted.has(path)) kept.add(path)
    else await cache.delete(request)
  }

  const missing = [ ...wanted ].filter((path) => !kept.has(path))
  const progress = () => report({ total: wanted.size, kept: kept.size })
  progress()

  let failed = false
  async function download() {
    while (!failed && !cancelled()) {
      const path = missing.shift()
      if (!path) return
      try {
        const response = await get(path)
        // An image replaced in the meantime comes with the next changes.
        if (response.status === 404) continue
        if (!response.ok) throw new Error(`${path}: ${response.status}`)
        await cache.put(path, response)
        kept.add(path)
        progress()
      } catch {
        failed = true
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, download))
}
