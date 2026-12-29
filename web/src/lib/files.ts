import { count } from "./coffee"
import type { Attachment, Message } from "./db"

export const originalUrl = ({ id }: Pick<Attachment, "id">) => `/api/v1/attachments/${id}/original`

// What he recorded, or the spoken version of an answer. There is never more than one.
export const voiceOf = ({ attachments }: Message) => attachments.find(({ kind }) => kind === "voice")

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })

export const size = (bytes: number) =>
  bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${number.format(bytes / 1e6)} MB`

const NAMES = { photo: [ "Foto", "fotos" ], video: [ "Vídeo", "vídeos" ], audio: [ "Áudio", "áudios" ], voice: [ "Áudio", "áudios" ] } as const

// For a message without words. Only the name of a file says something: a
// camera calls everything IMG_1301.
export function describe(attachments: Attachment[]): string {
  const [ first, ...others ] = attachments
  if (!first) return ""
  if (!others.length) return first.kind === "file" ? first.name : NAMES[first.kind][0]
  const same = first.kind !== "file" && others.every(({ kind }) => kind === first.kind)
  return count(attachments.length, "", same ? NAMES[first.kind as keyof typeof NAMES][1] : "arquivos")
}

// Width divided by height. What is cut from a panorama is seen when it opens.
export const proportion = ({ width, height }: Attachment) =>
  width && height ? Math.min(Math.max(width / height, 0.5), 2.5) : 1

// The small copies to keep on the device, latest messages first.
export const photoDigests = (messages: Message[]): string[] =>
  messages.toSorted((a, b) => b.id - a.id).flatMap(({ attachments }) => attachments.flatMap(({ digest }) => digest ?? []))
