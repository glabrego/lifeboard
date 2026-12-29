import { Refused, Unreachable, explain } from "./api"
import { Microphone } from "./microphone"
import { pauseOthers } from "./playing"
import { deleteIt, deliver, sendIt, Upload, wait } from "./uploads.svelte"

// In seconds. The server refuses more than this.
const LONGEST = 600
// In ms.
const SHORTEST = 1000
const EVERY = 100
// More bars than fit in the widest screen.
const SILENCE: number[] = Array(120).fill(0)
// The live wave is relative to the loudest sound so far, but a quiet room isn't one.
const QUIET = 0.02

const STOPPED = {
  limit: "A gravação parou em 10 minutos, que é o máximo. Você pode enviar ou descartar.",
  interrupted: "A gravação foi interrompida. O que você falou até ali está aqui, para enviar ou descartar.",
  left: "A gravação parou quando você saiu da conversa. Você pode enviar ou descartar.",
  closed: "A gravação parou quando você fechou a captura. Você pode enviar ou descartar."
}

const REFUSALS: Record<string, string> = {
  NotAllowedError: "Sem permissão para usar o microfone. No iPhone, veja em Ajustes, Apps, Safari, Microfone, e abra o Lifeboard de novo. No computador, veja nas permissões do site.",
  NotFoundError: "Nenhum microfone encontrado. Conecte um e tente de novo.",
  NotReadableError: "Não deu para usar o microfone. Veja se outro aplicativo está com ele e tente de novo."
}

export type Post = (message: { text: string, key: string, attachments: string[] }) => Promise<unknown>

// A voice being recorded in a channel, and then waiting to be sent. It is only in
// memory, but outlives the screen, as the rest of the draft.
export class Recording {
  // In "kept" it stopped, and he decides.
  state = $state<"" | "asking" | "recording" | "kept" | "sending" | "failed">("")
  seconds = $state(0)
  // The latest sounds, and the loudest of all.
  levels = $state.raw(SILENCE)
  loudest = $state(QUIET)
  notice = $state("")
  problem = $state("")

  #microphone: Microphone | undefined
  #clock: ReturnType<typeof setInterval> | undefined
  #ending: Promise<void> | undefined
  #upload: Upload | undefined = $state.raw()
  // Of the message. The same one in every try, so that it is never sent twice.
  #key = ""
  #left = false

  // Not derived values: the first screen makes this, and they would stop with it.
  // Whether there is something in the place of the field.
  get active() { return this.state !== "" && this.state !== "asking" }
  // The message is on its way, and can't be taken back.
  get locked() { return this.state === "sending" && this.#upload?.state === "there" }

  // The file, once it stopped and there is something to hear.
  get upload() { return this.#upload }

  constructor(readonly put = sendIt, readonly forget = deleteIt, readonly pause = wait) {}

  async start() {
    if (this.state) return
    this.#clear()
    this.state = "asking"
    this.#left = false
    pauseOthers()
    try {
      const microphone = await Microphone.open(() => { if (this.#microphone === microphone) this.#end("interrupted") })
      // He went away while the browser was asking him.
      if (this.#left || document.hidden) {
        this.state = ""
        microphone.stop()
        return
      }
      this.#microphone = microphone
      this.state = "recording"
      hold(this)
      this.#clock = setInterval(() => this.#tick(microphone), EVERY)
    } catch (error) {
      this.state = ""
      this.problem = REFUSALS[(error as Error).name] ?? "Este navegador não grava áudio."
    }
  }

  // For him to hear it before he sends it.
  stop() { return this.#end() }

  // What is sent next is another message, with the same voice.
  renew() { return this.#key = crypto.randomUUID() }

  // Stops it, if it is still going, and sends it. Returns whether it was sent.
  async send(post: Post): Promise<boolean> {
    if (this.state === "recording") this.#end()
    await this.#ending
    const upload = this.#upload
    if (!upload || (this.state !== "kept" && this.state !== "failed")) return false
    this.state = "sending"
    this.notice = this.problem = ""
    if (upload.state !== "there" && !await deliver(upload, this.put, this.pause)) {
      // Unless he discarded it.
      if (this.#upload === upload) this.#fail(`O áudio não foi enviado: ${upload.problem}.`)
      return false
    }
    try {
      await post({ text: "", key: this.#key, attachments: [ upload.key ] })
      this.#clear()
      return true
    } catch (error) {
      // The server deletes, after a day, what wasn't in a message.
      if (error instanceof Refused && error.reason === "missing_attachment") upload.state = "waiting"
      this.#fail(error instanceof Unreachable ? "O áudio não foi enviado. Ele fica aqui até o Lifeboard ser fechado, e você pode tentar de novo." : explain(error))
      return false
    }
  }

  #fail(problem: string) {
    this.state = "failed"
    this.notice = ""
    this.problem = problem
  }

  discard() {
    this.#microphone?.stop()
    const upload = this.#upload
    upload?.stopping.abort()
    if (upload && upload.state !== "waiting") this.forget(upload.key).catch(() => {})
    this.#clear()
  }

  // The microphone is never on in a screen that he isn't seeing.
  async leave(why: "left" | "closed" = "left") {
    this.#left = true
    if (this.state === "recording") await this.#end(why)
  }

  #tick(microphone: Microphone) {
    this.seconds = microphone.elapsed / 1000
    this.levels = [ ...this.levels.slice(1), microphone.measure() ]
    this.loudest = Math.max(QUIET, microphone.loudest)
    if (this.seconds >= LONGEST) this.#end("limit")
  }

  // Only the first reason counts.
  #end(why?: keyof typeof STOPPED): Promise<void> | undefined {
    if (this.state !== "recording") return this.#ending
    this.state = "kept"
    clearInterval(this.#clock)
    return this.#ending = this.#keep(this.#microphone!, why)
  }

  async #keep(microphone: Microphone, why?: keyof typeof STOPPED) {
    const file = await microphone.stop()
    // Discarded in the meantime.
    if (this.#microphone !== microphone) return
    const { elapsed } = microphone
    if (elapsed < SHORTEST || !file.size) {
      this.#clear()
      this.notice = file.size ? "Ficou muito curto, e foi descartado. Toque, fale e depois envie." : "O microfone não gravou nada. Tente de novo."
      return
    }
    // As he saw it in the bar.
    this.seconds = Math.min(Math.floor(elapsed / 1000), LONGEST)
    this.#upload = new Upload(file.name, file.size, file, undefined, { seconds: this.seconds, wave: microphone.wave })
    this.#key = crypto.randomUUID()
    if (why) this.notice = STOPPED[why]
  }

  #clear() {
    clearInterval(this.#clock)
    this.#microphone = this.#upload = this.#ending = undefined
    this.state = this.notice = this.problem = ""
    this.seconds = 0
    this.levels = SILENCE
    this.loudest = QUIET
    release(this)
  }
}

// The recordings that closing the page would lose. Only a computer asks first.
const held = new Set<Recording>()
const ask = (event: Event) => event.preventDefault()

export const holding = () => held.size > 0

function hold(recording: Recording) {
  held.add(recording)
  window.addEventListener("beforeunload", ask)
}

function release(recording: Recording) {
  held.delete(recording)
  if (!holding()) window.removeEventListener("beforeunload", ask)
}
