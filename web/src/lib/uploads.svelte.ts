import { Refused, send, sendFile } from "./api"
import type { Attachment } from "./db"

export const MOST = 10
export const LARGEST = 100 * 1024 * 1024
const PARALLEL = 2
// In ms. On an iPhone the first try can fail and the next one work.
const PAUSES = [ 1000, 3000, 8000 ]

const REASONS: Record<string, string> = {
  too_large: "passa de 100 MB",
  invalid: "o arquivo não pôde ser lido",
  no_space: "o Lifeboard está sem espaço",
  forbidden: "este aparelho não tem permissão",
  gone: "já foi apagado do Lifeboard, escolha de novo"
}

const path = (key: string) => `/api/v1/attachments/${key}`

// What the server can't know by itself about something he recorded.
export interface Voice { seconds: number, wave: string | null }

// A file chosen for a message, sent as it is. The key keeps it from being
// stored twice.
export class Upload {
  state = $state<"waiting" | "going" | "there" | "failed">("waiting")
  // How much was sent, from 0 to 1.
  part = $state(0)
  problem = $state("")
  attachment = $state.raw<Attachment | null>(null)
  readonly preview: string | null
  readonly stopping = new AbortController()

  constructor(readonly name: string, readonly bytes: number, readonly file: File | null = null, readonly key: string = crypto.randomUUID(), readonly voice: Voice | null = null) {
    this.preview = file?.type.startsWith("image/") ? URL.createObjectURL(file) : null
  }

  release() { if (this.preview) URL.revokeObjectURL(this.preview) }
}

export type Put = (upload: Upload, report: (part: number) => void, signal: AbortSignal) => Promise<Attachment>

export const sendIt: Put = ({ key, file, voice }, report, signal) =>
  sendFile(path(key), file!, report, signal, voice ? { "X-Voice-Seconds": String(voice.seconds), ...(voice.wave ? { "X-Voice-Wave": voice.wave } : {}) } : {})
export const deleteIt = (key: string): Promise<unknown> => send("DELETE", path(key))
export const wait = (time: number): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, time))

// Tries again by itself while that can help. Returns whether it got there: if not,
// it says why, unless he gave up on it.
export async function deliver(upload: Upload, put: Put, pause: typeof wait): Promise<boolean> {
  const { signal } = upload.stopping
  upload.state = "going"
  for (let tries = 0; !signal.aborted; tries += 1) {
    upload.part = 0
    try {
      upload.attachment = await put(upload, (part) => { upload.part = part }, signal)
      upload.state = "there"
      return true
    } catch (error) {
      if (signal.aborted) break
      const time = PAUSES[tries]
      if (time === undefined || !passing(error)) {
        upload.problem = (error instanceof Refused && REASONS[error.reason]) || "não chegou ao Lifeboard"
        upload.state = "failed"
        break
      }
      await pause(time)
    }
  }
  return false
}

// The files of the message being written, in the order he chose them.
export class Uploads {
  list = $state.raw<Upload[]>([])
  #going = 0

  constructor(readonly changed: () => void, readonly put = sendIt, readonly forget = deleteIt, readonly pause = wait) {}

  // Returns what was refused, in words.
  add(files: File[]): string {
    const large = files.filter(({ size }) => size > LARGEST)
    const empty = files.filter(({ size }) => size === 0)
    const good = files.filter(({ size }) => size > 0 && size <= LARGEST)
    const fitting = good.slice(0, MOST - this.list.length)
    const extra = good.length - fitting.length

    this.list = [ ...this.list, ...fitting.map((file) => new Upload(file.name, file.size, file)) ]
    this.#next()
    this.changed()
    return [
      large.length && `${named(large)} ${large.length === 1 ? "tem mais de 100 MB e ficou" : "têm mais de 100 MB e ficaram"} de fora.`,
      empty.length && `${named(empty)} ${empty.length === 1 ? "está vazio e ficou" : "estão vazios e ficaram"} de fora.`,
      extra && `Cabem ${MOST} arquivos em cada mensagem, e ${extra} ${extra === 1 ? "ficou" : "ficaram"} de fora.`
    ].filter(Boolean).join(" ")
  }

  // Files that were already on the server when Lifeboard was closed.
  restore(files: { key: string, attachment: Attachment }[]) {
    this.list = files.map(({ key, attachment }) => {
      const upload = new Upload(attachment.name, attachment.bytes, null, key)
      upload.attachment = attachment
      upload.state = "there"
      return upload
    })
  }

  remove(upload: Upload) {
    const started = upload.state !== "waiting"
    this.#drop([ upload ])
    upload.stopping.abort()
    // The server deletes by itself, after a day, what it isn't told about.
    if (started) this.forget(upload.key).catch(() => {})
    this.changed()
  }

  sent(uploads: Upload[]) { this.#drop(uploads) }

  retry() {
    for (const upload of this.list) if (upload.state === "failed" && upload.file) upload.state = "waiting"
    this.#next()
  }

  // The server doesn't have some of them anymore, and doesn't say which. The
  // same key makes it harmless to send one that is still there.
  missing() {
    for (const upload of this.list) {
      upload.attachment = null
      upload.state = upload.file ? "waiting" : "failed"
      upload.problem = REASONS.gone!
    }
    this.#next()
    this.changed()
  }

  #drop(uploads: Upload[]) {
    this.list = this.list.filter((upload) => !uploads.includes(upload))
    for (const upload of uploads) upload.release()
  }

  #next() {
    for (const upload of this.list) {
      if (this.#going === PARALLEL) return
      if (upload.state === "waiting") this.#send(upload)
    }
  }

  async #send(upload: Upload) {
    this.#going += 1
    if (await deliver(upload, this.put, this.pause)) this.changed()
    this.#going -= 1
    this.#next()
  }
}

// Whether the same request can work a little later.
const passing = (error: unknown) => !(error instanceof Refused) || (error.status >= 500 && error.reason !== "no_space")

const list = new Intl.ListFormat("pt-BR")
const named = (files: File[]) => list.format(files.map(({ name }) => name))
