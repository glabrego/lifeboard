import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { Refused, Unreachable } from "../src/lib/api"
import type { Attachment } from "../src/lib/db"
import { holding, Recording } from "../src/lib/recording.svelte"
import type { Put } from "../src/lib/uploads.svelte"

class Track extends EventTarget { stop = vi.fn() }

// It gives what it has when it is stopped, a moment later, as the real one.
class Recorder extends EventTarget {
  static supported = [ "audio/mp4", "audio/webm;codecs=opus" ]
  static isTypeSupported = (type: string) => Recorder.supported.includes(type)
  static last: Recorder
  static heard = "voice"
  state = "inactive"
  constructor(readonly stream: unknown, readonly options: MediaRecorderOptions) { super(); Recorder.last = this }
  start() { this.state = "recording" }
  stop() {
    this.state = "inactive"
    setTimeout(() => {
      this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob([ Recorder.heard ], { type: this.options.mimeType }) }))
      this.dispatchEvent(new Event("stop"))
    })
  }
}

// A second of silence for each one of these, and then a constant sound.
let quiet = 2
class Context {
  static broken = false
  state = "running"
  sampleRate = 8000
  #began = performance.now()
  constructor() { if (Context.broken) throw new Error() }
  createAnalyser = () => ({
    fftSize: 2048,
    getFloatTimeDomainData: (samples: Float32Array) => { samples.fill(performance.now() - this.#began > quiet * 1000 ? 0.3 : 0) }
  })
  createMediaStreamSource = () => ({ connect: () => {} })
  resume = async () => {}
  close = async () => {}
}

let track: Track
let page: EventTarget & { hidden: boolean }
let screen: EventTarget
let ask: ReturnType<typeof vi.fn>
const all: Recording[] = []

beforeEach(() => {
  vi.useFakeTimers()
  Recorder.supported = [ "audio/mp4", "audio/webm;codecs=opus" ]
  Recorder.heard = "voice"
  track = new Track()
  page = Object.assign(new EventTarget(), { hidden: false, querySelectorAll: () => [] })
  screen = new EventTarget()
  ask = vi.fn(async () => ({ getTracks: () => [ track ] }))
  vi.stubGlobal("document", page)
  vi.stubGlobal("window", screen)
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: ask } })
  vi.stubGlobal("MediaRecorder", Recorder)
  vi.stubGlobal("AudioContext", Context)
  Context.broken = false
})
afterEach(() => {
  for (const recording of all.splice(0)) recording.discard()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const stored = { id: 1, kind: "voice" } as Attachment

// Each request is answered with the next of these, and then all of them work.
function server(...failures: Error[]) {
  const puts: { key: string, seconds: number, wave: string | null, type: string }[] = []
  const posts: { key: string, attachments: string[] }[] = []
  const removed: string[] = []
  const put: Put = async ({ key, voice, file }) => {
    puts.push({ key, ...voice!, type: file!.type })
    const failure = failures.shift()
    if (failure) throw failure
    return stored
  }
  const recording = new Recording(put, async (key) => { removed.push(key) }, async () => {})
  all.push(recording)
  return { recording, puts, posts, removed, post: async (message: { key: string, attachments: string[] }) => { posts.push(message) } }
}

async function record(recording: Recording, time: number) {
  await recording.start()
  await vi.advanceTimersByTimeAsync(time)
}
const kept = async (recording: Recording, done: Promise<unknown>) => { await vi.advanceTimersByTimeAsync(10); await done; return recording.state }

test("records and sends the voice alone, with its length", async () => {
  const { recording, puts, posts, post } = server()
  await record(recording, 6200)
  expect(recording.state).toBe("recording")
  expect(Math.floor(recording.seconds)).toBe(6)
  expect(ask).toHaveBeenCalledWith({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  expect(Recorder.last.options).toEqual({ mimeType: "audio/mp4", audioBitsPerSecond: 64000 })
  expect(holding()).toBe(true)

  const sent = recording.send(post)
  expect(track.stop).toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(10)
  expect(await sent).toBe(true)
  // Two seconds of silence, and the rest as loud as it gets.
  expect(puts).toEqual([ { key: expect.any(String), seconds: 6, wave: expect.stringMatching(/^0{18,22}[1-9a-f]?f{40,45}$/), type: "audio/mp4" } ])
  expect(posts).toEqual([ { text: "", key: expect.any(String), attachments: [ puts[0]!.key ] } ])
  expect(recording.state).toBe("")
  expect(holding()).toBe(false)
})

test("records in the other format where there is no mp4", async () => {
  Recorder.supported = [ "audio/webm;codecs=opus" ]
  const { recording, puts, post } = server()
  await record(recording, 2000)
  const sent = recording.send(post)
  await vi.advanceTimersByTimeAsync(10)
  await sent
  expect(Recorder.last.options.mimeType).toBe("audio/webm;codecs=opus")
  expect(puts[0]!.type).toBe("audio/webm")
})

test("doesn't send what is too short, and says so", async () => {
  const { recording, puts, post } = server()
  await record(recording, 700)
  const sent = recording.send(post)
  await vi.advanceTimersByTimeAsync(10)
  expect(await sent).toBe(false)
  expect([ recording.state, puts.length, holding() ]).toEqual([ "", 0, false ])
  expect(recording.notice).toMatch(/muito curto/)
})

test("stops at ten minutes, and keeps it for him to decide", async () => {
  const { recording, puts, post } = server()
  await record(recording, 601_000)
  expect(recording.state).toBe("kept")
  expect(recording.notice).toMatch(/10 minutos/)
  expect(track.stop).toHaveBeenCalled()
  expect(puts).toEqual([])
  await recording.send(post)
  expect(puts[0]!.seconds).toBe(600)
})

test("keeps what there was when the system interrupts it", async () => {
  const interruptions = [
    () => track.dispatchEvent(new Event("mute")), () => track.dispatchEvent(new Event("ended")),
    () => { page.hidden = true; page.dispatchEvent(new Event("visibilitychange")) }, () => Recorder.last.stop()
  ]
  for (const interrupt of interruptions) {
    page.hidden = false
    track = new Track()
    const { recording, puts, post } = server()
    await record(recording, 3000)
    interrupt()
    await vi.advanceTimersByTimeAsync(5000)
    expect(recording.state).toBe("kept")
    expect(recording.notice).toMatch(/interrompida/)
    expect(track.stop).toHaveBeenCalled()
    expect(puts).toEqual([])
    await recording.send(post)
    expect(puts[0]!.seconds).toBe(3)
  }
})

test("keeps it when he leaves the conversation, and opens nothing if the browser was still asking", async () => {
  const { recording } = server()
  await record(recording, 2000)
  expect(await kept(recording, recording.leave())).toBe("kept")
  expect(recording.notice).toMatch(/saiu da conversa/)

  const other = server().recording
  track = new Track()
  const started = other.start()
  other.leave()
  await started
  expect(other.state).toBe("")
  expect(track.stop).toHaveBeenCalled()
})

test("stops for him to hear it, and then sends the same recording", async () => {
  const { recording, puts, posts, post } = server()
  await record(recording, 4000)
  expect(recording.upload).toBeUndefined()
  expect(await kept(recording, recording.stop()!)).toBe("kept")
  expect(track.stop).toHaveBeenCalled()
  expect([ recording.notice, puts.length, holding() ]).toEqual([ "", 0, true ])
  expect(recording.upload).toMatchObject({ file: { type: "audio/mp4" }, voice: { seconds: 4 } })
  expect(await recording.send(post)).toBe(true)
  expect(posts[0]!.attachments).toEqual([ puts[0]!.key ])
  expect(recording.upload).toBeUndefined()
})

test("says that it stopped with the sheet, and can become another message", async () => {
  const { recording, posts, post } = server()
  await record(recording, 2000)
  await kept(recording, recording.leave("closed"))
  expect(recording.notice).toMatch(/fechou a captura/)
  const key = recording.renew()
  await recording.send(post)
  expect(posts[0]!.key).toBe(key)
})

test("discards without a trace", async () => {
  const { recording, puts, removed } = server()
  await record(recording, 2000)
  recording.discard()
  await vi.advanceTimersByTimeAsync(10)
  expect([ recording.state, recording.notice, puts.length, removed.length, holding() ]).toEqual([ "", "", 0, 0, false ])
  expect(track.stop).toHaveBeenCalled()
  // And the next one is another.
  await record(recording, 1500)
  expect(recording.state).toBe("recording")
})

test("tries again with the same keys, so it never becomes two messages", async () => {
  const { recording, puts, posts } = server(...Array.from({ length: 4 }, () => new Unreachable()))
  let lost = true
  // It arrives, and only the answer is lost.
  const post = async (message: { key: string, attachments: string[] }) => { posts.push(message); if (lost) { lost = false; throw new Unreachable() } }
  await record(recording, 4000)
  expect(await kept(recording, recording.send(post))).toBe("failed")
  expect(recording.problem).toBe("O áudio não foi enviado: não chegou ao Lifeboard.")
  expect([ puts.length, posts.length, holding() ]).toEqual([ 4, 0, true ])

  expect(await recording.send(post)).toBe(false)
  expect(recording.state).toBe("failed")
  expect(await recording.send(post)).toBe(true)
  expect(puts.length).toBe(5)
  expect(new Set(puts.map(({ key }) => key)).size).toBe(1)
  expect(posts[1]).toEqual(posts[0])
})

test("sends the file again when the server doesn't have it anymore", async () => {
  const { recording, puts, post } = server()
  await record(recording, 4000)
  expect(await kept(recording, recording.send(async () => { throw new Refused(422, "missing_attachment") }))).toBe("failed")
  expect(await recording.send(post)).toBe(true)
  expect(puts.map(({ key }) => key)).toEqual([ puts[0]!.key, puts[0]!.key ])
})

test("takes back what was on its way when he discards it", async () => {
  const { recording, puts, removed, post } = server(new Refused(500, "unknown"), new Refused(422, "invalid"))
  await record(recording, 4000)
  expect(await kept(recording, recording.send(post))).toBe("failed")
  recording.discard()
  expect(removed).toEqual([ puts[0]!.key ])
  expect([ recording.state, recording.problem ]).toEqual([ "", "" ])
})

test("says what to do without a microphone", async () => {
  const { recording } = server()
  const reasons: [ string, RegExp ][] = [ [ "NotAllowedError", /Ajustes, Apps, Safari, Microfone/ ], [ "NotFoundError", /Nenhum microfone/ ], [ "NotReadableError", /outro aplicativo/ ], [ "TypeError", /não grava áudio/ ] ]
  for (const [ name, words ] of reasons) {
    ask.mockRejectedValueOnce(Object.assign(new Error(), { name }))
    await recording.start()
    expect(recording.problem).toMatch(words)
    expect(recording.state).toBe("")
  }
})

test("asks before the page closes only while there is something to lose", async () => {
  const closing = () => { const event = new Event("beforeunload", { cancelable: true }); screen.dispatchEvent(event); return event.defaultPrevented }
  const { recording } = server()
  expect(closing()).toBe(false)
  await record(recording, 2000)
  expect(closing()).toBe(true)
  recording.discard()
  expect(closing()).toBe(false)
})

test("sends it without a wave when the sound can't be measured, and never a false silence", async () => {
  Context.broken = true
  const { recording, puts, post } = server()
  await record(recording, 3000)
  expect(await kept(recording, recording.send(post))).toBe("")
  expect(puts[0]!.wave).toBeNull()
})

test("remembers the sound of ten minutes without growing forever", async () => {
  const { recording, puts, post } = server()
  await record(recording, 601_000)
  expect(recording.levels.length).toBeLessThanOrEqual(120)
  await recording.send(post)
  expect(puts[0]!.wave).toMatch(/^[c-f]f{63}$/)
})
