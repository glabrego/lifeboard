import { keepDraft, readDraft } from "./conversations"
import { Recording } from "./recording.svelte"
import { Uploads, type Upload } from "./uploads.svelte"

// The place of what he captures. No channel has this id.
export const CAPTURED = 0

// The message being written in a channel. It outlives the screen, so the files
// go on while he looks at something else.
export class Draft {
  text = $state("")
  // Files that hadn't arrived when Lifeboard was closed. Only he can choose them again.
  readonly lost: string[]
  readonly files = new Uploads(() => this.keep())
  // Sent by itself, and never kept on the device.
  readonly voice = new Recording()
  key: string

  constructor(readonly channel: number) {
    const { text, key, files } = readDraft(channel)
    this.text = text
    this.key = key
    this.files.restore(files.flatMap(({ key, attachment }) => attachment ? { key, attachment } : []))
    this.lost = files.filter(({ attachment }) => !attachment).map(({ name }) => name)
    if (this.lost.length) this.keep()
  }

  keep() {
    // What comes next is another message.
    if (!this.text && !this.files.list.length) this.key = crypto.randomUUID()
    const files = this.files.list.map(({ key, name, attachment }) => ({ key, name, attachment }))
    keepDraft(this.channel, { text: this.text, key: this.key, files })
  }

  // What is here goes as another message.
  renew() {
    this.key = crypto.randomUUID()
    this.keep()
    return this.key
  }

  sent(uploads: Upload[]) {
    this.text = ""
    this.key = crypto.randomUUID()
    this.files.sent(uploads)
    this.keep()
  }
}

const drafts = new Map<number, Draft>()

export function draftOf(channel: number): Draft {
  const draft = drafts.get(channel) ?? new Draft(channel)
  drafts.set(channel, draft)
  return draft
}
