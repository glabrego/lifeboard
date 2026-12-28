// The wave of a voice: how loud it is in 64 equal parts of its time, each a digit
// from 0 to f. The assistant measures its own voices in the same way.
export const PARTS = 64

// The powers are of equal times. Relative to the loudest part, so that a quiet
// recording also has a shape.
export function waveOf(powers: number[]): string {
  const size = powers.length / PARTS
  const levels = Array.from({ length: PARTS }, (_, part) => {
    const [ from, to ] = [ part * size, (part + 1) * size ]
    let sum = 0
    for (let i = Math.floor(from); i < to && i < powers.length; i += 1) sum += powers[i]! * (Math.min(i + 1, to) - Math.max(i, from))
    return Math.sqrt(sum / size)
  })
  const loudest = Math.max(...levels)
  return levels.map((level) => (loudest > 0 ? Math.round(level / loudest * 15) : 0).toString(16)).join("")
}

// From 0 to 1, one for each bar that fits. A narrow place has fewer bars, and none is lost in them.
export function joined(wave: string, most: number): number[] {
  const count = Math.min(most, wave.length)
  return Array.from({ length: count }, (_, i) =>
    Math.max(...Array.from(wave.slice(Math.floor(i * wave.length / count), Math.floor((i + 1) * wave.length / count)), (digit) => parseInt(digit, 16) / 15)))
}

// In ms. Ten minutes are 24,000 numbers.
const MOMENT = 25

// What was heard since the beginning of a recording.
export class Sound {
  readonly powers: number[] = []
  loudest = 0

  // In samples for each second.
  constructor(readonly rate: number) {}

  // Takes the latest samples, and measures what is new in them. When it was too long
  // ago, the oldest ones stand for it. Returns how loud it was, as an amplitude.
  add(samples: Float32Array, elapsed: number): number {
    const before = this.powers.length
    const length = Math.round(MOMENT / 1000 * this.rate)
    while ((this.powers.length + 1) * MOMENT <= elapsed) {
      const ago = Math.round((elapsed - this.powers.length * MOMENT) / 1000 * this.rate)
      const from = Math.max(samples.length - ago, 0)
      this.powers.push(mean(samples.subarray(from, from + length).map((sample) => sample * sample)))
    }
    const level = Math.sqrt(mean(this.powers.slice(before)))
    this.loudest = Math.max(this.loudest, level)
    return level
  }

  get wave() { return waveOf(this.powers) }
}

const mean = (values: ArrayLike<number> & Iterable<number>) => {
  let sum = 0
  for (const value of values) sum += value
  return values.length ? sum / values.length : 0
}
