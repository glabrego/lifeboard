import { Sound } from "./wave"

// An iPhone only makes and plays the first.
const TYPES = [ "audio/mp4", "audio/webm;codecs=opus" ]
const BITS = 64000
// About a third of a second, which is longer than the time between two measures.
const SAMPLES = 16384

// One use of the microphone, from the permission until it is released.
export class Microphone {
  readonly #recorder: MediaRecorder
  readonly #stopped: Promise<void>
  readonly #parts: Blob[] = []
  readonly #began = performance.now()
  #ended: number | undefined
  #context: AudioContext | undefined
  #analyser: AnalyserNode | undefined
  #sound: Sound | undefined
  #heard = false
  #awake: Promise<WakeLockSentinel | undefined> | undefined

  // Has to be called while a tap is handled, or an iPhone refuses.
  static async open(interrupted: () => void): Promise<Microphone> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    try {
      return new Microphone(stream, interrupted)
    } catch (error) {
      release(stream)
      throw error
    }
  }

  constructor(readonly stream: MediaStream, readonly interrupted: () => void) {
    this.#recorder = new MediaRecorder(stream, { mimeType: TYPES.find((type) => MediaRecorder.isTypeSupported(type)), audioBitsPerSecond: BITS })
    this.#recorder.addEventListener("dataavailable", ({ data }) => { this.#parts.push(data) })
    this.#stopped = new Promise((resolve) => this.#recorder.addEventListener("stop", () => { resolve(); interrupted() }))
    // A call, or another app that takes the microphone.
    for (const track of stream.getTracks()) for (const event of [ "ended", "mute" ]) track.addEventListener(event, interrupted)
    document.addEventListener("visibilitychange", this.#hidden)
    this.#recorder.start()
    this.#analyse()
    // Otherwise the phone locks while he talks, and that ends the recording.
    this.#awake = navigator.wakeLock?.request("screen").catch(() => undefined)
  }

  // In ms.
  get elapsed() { return (this.#ended ?? performance.now()) - this.#began }

  get loudest() { return this.#sound?.loudest ?? 0 }

  // Null when it couldn't be measured, which isn't silence.
  get wave() { return this.#heard ? this.#sound!.wave : null }

  // Listens to what came since the last time, and says how loud it was.
  measure(): number {
    if (!this.#analyser || !this.#sound || this.#ended !== undefined) return 0
    this.#heard ||= this.#context!.state === "running"
    const samples = new Float32Array(this.#analyser.fftSize)
    this.#analyser.getFloatTimeDomainData(samples)
    return this.#sound.add(samples, this.elapsed)
  }

  // The microphone is released at once, and what was recorded comes a moment later.
  async stop(): Promise<File> {
    this.measure()
    this.#ended ??= performance.now()
    document.removeEventListener("visibilitychange", this.#hidden)
    if (this.#recorder.state !== "inactive") this.#recorder.stop()
    release(this.stream)
    this.#context?.close().catch(() => {})
    this.#awake?.then((lock) => lock?.release())
    await this.#stopped
    const type = (this.#parts[0]?.type || this.#recorder.mimeType).split(";")[0]!
    return new File(this.#parts, type === "audio/webm" ? "audio.webm" : "audio.m4a", { type })
  }

  #hidden = () => { if (document.hidden) this.interrupted() }

  // Only for the wave, so the recording goes on without it.
  #analyse() {
    try {
      this.#context = new AudioContext()
      this.#analyser = this.#context.createAnalyser()
      this.#analyser.fftSize = SAMPLES
      this.#context.createMediaStreamSource(this.stream).connect(this.#analyser)
      this.#context.resume().catch(() => {})
      this.#sound = new Sound(this.#context.sampleRate)
    } catch { /* There is no wave. */ }
  }
}

const release = (stream: MediaStream) => { for (const track of stream.getTracks()) track.stop() }
