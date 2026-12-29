import { flushSync } from "svelte"
import { explain, Refused, Unreachable } from "./api"
import { same, type Attempt } from "./captured"
import { conversationPath } from "./conversations"
import { db, type Channel } from "./db"
import { CAPTURED, draftOf } from "./draft.svelte"
import { lifeboard } from "./lifeboard.svelte"
import type { Post } from "./recording.svelte"
import { router } from "./router.svelte"
import { wait } from "./uploads.svelte"

export type Place = "new" | "channel" | "task" | "event"

// What is told after the sheet closes. The assistant still has to answer to a "made" one.
export type News =
  | { kind: "sent", channel: number, name: string }
  | { kind: "made", channel: number, message: number, intent: "task" | "event" }
  | { kind: "failed" }
export interface Notice { key: string, what: News }

interface Target { to: string, path: string, body: (message: Parameters<Post>[0]) => unknown }
interface Answer { id: number, channel_id?: number }

const KEPT = "lifeboard-capture"
// In ms, and how many times.
const MOMENT = 50
const MOMENTS = 60

// The sheet for writing something down from any screen. What he wrote is a draft like
// the ones of the channels. See docs/decisions/0032.
class Capture {
  shown = $state(false)
  place = $state<Place>("new")
  sending = $state(false)
  problem = $state("")
  notices = $state.raw<Notice[]>([])
  // The last one he chose, also in another day.
  #channel = $state<number>()
  #tried: Attempt | undefined

  constructor() {
    try {
      const { channel, tried } = JSON.parse(localStorage.getItem(KEPT) ?? "{}")
      this.#channel = channel
      this.#tried = tried
    } catch { /* As in the first time. */ }
  }

  get draft() { return draftOf(CAPTURED) }
  get channels() { return lifeboard.channels.filter(({ kind }) => kind === "channel") }
  get channel() { return this.channels.find(({ id }) => id === this.#channel) }

  // Has to be called while a tap is handled. An iPhone only opens the keyboard for a
  // field that gets the focus before the tap ends, so the sheet can't wait to be drawn.
  open() {
    if (this.shown) return
    const { lost } = this.draft
    this.problem = lost.length ? `Não chegaram ao Lifeboard antes de ele fechar: ${lost.join(", ")}. Escolha de novo.` : ""
    lost.length = 0
    this.place = "new"
    this.notices = this.notices.filter(({ what }) => what.kind !== "failed")
    flushSync(() => { this.shown = true })
  }

  // The sheet covers the screen in the history: see router.cover.
  close() { router.uncover() }

  choose(channel: number) {
    this.#channel = channel
    this.#keep()
  }

  dismiss(notice: Notice) { this.notices = this.notices.filter(({ key }) => key !== notice.key) }

  async send() {
    if (this.sending || lifeboard.offline) return
    const { draft, place, channel } = this
    const { files, voice } = draft
    if (place === "channel" && !channel) {
      this.problem = "Escolha o canal."
      return
    }
    const target = targetOf(place, channel?.id)
    this.sending = true
    this.problem = ""
    let answer: Answer | undefined
    try {
      if (voice.active) {
        const post: Post = async (message) => { answer = await this.#post(target, message, [ voice.upload!.attachment!.id ], () => voice.renew()) }
        // It says by itself what went wrong.
        if (!await voice.send(post) && voice.state === "failed") this.#failed()
      } else {
        const chosen = files.list
        const message = { text: draft.text.trim(), key: draft.key, attachments: chosen.map(({ key }) => key) }
        answer = await this.#post(target, message, chosen.map(({ attachment }) => attachment!.id), () => draft.renew())
        if (answer) draft.sent(chosen)
        // They are in the message that had arrived.
        else { files.sent(chosen); draft.keep() }
      }
      if (answer) await this.#sent(place, answer, channel)
    } catch (error) {
      const reason = error instanceof Refused ? error.reason : ""
      if (reason === "missing_attachment") files.missing()
      this.problem = reason === "missing_attachment" ? "Não foi enviado, porque um arquivo já tinha sido apagado do Lifeboard. Isso acontece depois de um dia sem enviar." :
        reason === "not_found" && place === "channel" ? "Este canal não existe mais. Escolha outro." :
        error instanceof Unreachable ? "Não foi enviado. Fica guardado aqui, e você pode tentar de novo." : explain(error)
      this.#failed()
    } finally {
      this.sending = false
    }
  }

  // Undefined when nothing was sent, because an earlier try had arrived somewhere else.
  async #post({ to, path, body }: Target, message: Parameters<Post>[0], files: number[], renew: () => string): Promise<Answer | undefined> {
    const before = this.#tried?.key === message.key ? this.#tried : undefined
    const attempt = { key: message.key, to, text: message.text, files, after: Math.max(0, ...lifeboard.messages.map(({ id }) => id)) }
    if (before && !same(before, attempt)) {
      const place = await whereIs(before)
      attempt.key = renew()
      this.#try(undefined)
      if (place) {
        this.problem = `A tentativa anterior tinha chegado, e está em ${place}. O que você enviar agora vai como outra mensagem.`
        return
      }
    }

    this.#try(attempt)
    try {
      const answer = await lifeboard.change<Answer>("POST", path, body({ ...message, key: attempt.key }))
      this.#try(undefined)
      return answer
    } catch (error) {
      // A "no" is only about this try. The one before it may have arrived.
      if (error instanceof Refused) this.#try(before?.key === attempt.key ? before : undefined)
      throw error
    }
  }

  async #sent(place: Place, { id, channel_id }: Answer, channel?: Channel) {
    if (place === "new") {
      // The screen is empty until the conversation is on this device.
      const here = () => lifeboard.channels.some((other) => other.id === id)
      for (let i = 0; i < MOMENTS && !here(); i += 1) await wait(MOMENT)
      if (!this.shown || !here()) return this.#tell({ kind: "sent", channel: id, name: "uma conversa temporária" })
      await this.#uncovered()
      return router.go(conversationPath(id))
    }
    this.close()
    if (place === "channel") this.#tell({ kind: "sent", channel: channel!.id, name: channel!.name })
    else this.#tell({ kind: "made", channel: channel_id!, message: id, intent: place })
  }

  // The browser goes back a moment later, and would undo what was opened before that.
  #uncovered() {
    const back = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }))
    this.close()
    return back
  }

  // He closed the sheet meanwhile, and wouldn't know.
  #failed() { if (!this.shown) this.#tell({ kind: "failed" }) }

  // The ones that wait for the assistant stay beside the new one.
  #tell(what: News) { this.notices = [ ...this.notices.filter(({ what }) => what.kind === "made"), { key: crypto.randomUUID(), what } ] }

  #try(attempt: Attempt | undefined) {
    this.#tried = attempt
    this.#keep()
  }

  #keep() { localStorage.setItem(KEPT, JSON.stringify({ channel: this.#channel, tried: this.#tried })) }
}

function targetOf(place: Place, channel?: number): Target {
  if (place === "new") return { to: place, path: "/api/v1/channels", body: (message) => ({ kind: "temporary", message }) }
  if (place === "channel") return { to: `channel ${channel}`, path: `/api/v1/channels/${channel}/messages`, body: (message) => message }
  return { to: place, path: "/api/v1/captures", body: (message) => ({ intent: place, ...message }) }
}

// The name of the conversation that has it, if it arrived. Only a new copy can tell.
async function whereIs({ to, text, files, after }: Attempt): Promise<string | undefined> {
  await lifeboard.refresh()
  if (lifeboard.offline) throw new Unreachable()
  const intent = to === "task" || to === "event" ? to : null
  const message = await db.messages.where("id").above(after).filter((message) => message.author === "owner" && message.intent === intent &&
    message.text === text && message.attachments.map(({ id }) => id).join() === files.join()).first()
  return message && ((await db.channels.get(message.channel_id))?.name ?? "outra conversa")
}

export const capture = new Capture()
