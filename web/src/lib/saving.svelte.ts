import { Refused, Unreachable } from "./api"
import type { Attachment } from "./db"
import { originalUrl } from "./files"

// In the installed app of an iPhone, a link to a file takes the place of
// Lifeboard, with no way back. The share sheet opens over it, and saves photos
// where the others are. A computer just downloads.
export function shares(attachments: Attachment[]): boolean {
  const files = attachments.map(({ name, type }) => new File([ "" ], name, { type }))
  return matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files })
}

export class Saving {
  state = $state<"" | "getting" | "ready">("")
  problem = $state("")
  #files: File[] = []

  async save(attachments: Attachment[]) {
    if (this.state === "getting") return
    this.problem = ""
    if (!shares(attachments)) return attachments.forEach(download)

    const again = this.state === "ready"
    try {
      if (!again) {
        this.state = "getting"
        this.#files = await Promise.all(attachments.map(original))
      }
      await navigator.share({ files: this.#files })
      this.state = ""
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ""
      // A tap is only worth some seconds, and a large file takes longer to
      // arrive. It is ready for the next one.
      this.state = name === "NotAllowedError" && !again ? "ready" : ""
      if (!this.state && name !== "AbortError") this.problem = explained(error)
    }
    if (!this.state) this.#files = []
  }
}

async function original(attachment: Attachment): Promise<File> {
  const response = await fetch(originalUrl(attachment)).catch(() => { throw new Unreachable() })
  if (!response.ok) throw new Refused(response.status, "unknown")
  return new File([ await response.blob() ], attachment.name, { type: attachment.type })
}

function download(attachment: Attachment) {
  const link = document.createElement("a")
  link.href = `${originalUrl(attachment)}?download=1`
  link.download = attachment.name
  link.click()
}

function explained(error: unknown): string {
  if (error instanceof Unreachable) return "Sem conexão com o Lifeboard."
  if (error instanceof Refused && error.status === 404) return "O original já foi apagado."
  return "Não deu certo. Tente de novo."
}
