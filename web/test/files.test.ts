import { expect, test } from "vitest"
import type { Attachment, Message } from "../src/lib/db"
import { describe, photoDigests, proportion, size } from "../src/lib/files"

const file = (more: Partial<Attachment> = {}): Attachment =>
  ({ id: 1, kind: "photo", name: "IMG_1.jpeg", type: "image/jpeg", bytes: 1, digest: "a", width: 1200, height: 1600, seconds: null, wave: null, transcript: null, original: true, ...more })
const pdf = file({ kind: "file", name: "roteiro.pdf", digest: null, width: null, height: null })

test("says what a message without words has", () => {
  expect(describe([ file() ])).toBe("Foto")
  expect(describe([ file(), file() ])).toBe("2 fotos")
  expect(describe([ file({ kind: "video" }) ])).toBe("Vídeo")
  expect(describe([ file({ kind: "audio" }), file({ kind: "audio" }) ])).toBe("2 áudios")
  expect(describe([ pdf ])).toBe("roteiro.pdf")
  expect(describe([ pdf, file() ])).toBe("2 arquivos")
  expect(describe([])).toBe("")
})

test("writes sizes the way a phone does", () => {
  expect([ 12, 480_000, 6_200_000, 104_000_000 ].map(size)).toEqual([ "1 KB", "480 KB", "6,2 MB", "104 MB" ])
})

test("keeps very long photos from taking the screen or almost disappearing", () => {
  expect(proportion(file())).toBe(0.75)
  expect(proportion(file({ width: 5000, height: 500 }))).toBe(2.5)
  expect(proportion(file({ width: 500, height: 5000 }))).toBe(0.5)
  expect(proportion(file({ width: null }))).toBe(1)
})

test("lists the small copies, latest messages first", () => {
  const message = (id: number, ...attachments: Attachment[]) => ({ id, attachments }) as Message
  expect(photoDigests([ message(1, file({ digest: "a" }), pdf), message(2, file({ digest: "b" }), file({ digest: "c" })) ])).toEqual([ "b", "c", "a" ])
})
