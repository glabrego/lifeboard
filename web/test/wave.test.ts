import { expect, test } from "vitest"
import { joined, PARTS, Sound, waveOf } from "../src/lib/wave"

test("reduces a recording to 64 digits, relative to its loudest part", () => {
  // Two powers for each part. Half of the amplitude is a fourth of the power.
  const powers = Array.from({ length: PARTS }, (_, i) => i < 32 ? [ 0.04, 0.04 ] : [ 0.01, 0.01 ]).flat()
  expect(waveOf(powers)).toBe("f".repeat(32) + "8".repeat(32))
  expect(waveOf(powers.map((power) => power / 1000))).toBe(waveOf(powers))
  // The root of the mean, and not the mean of the roots.
  expect(waveOf([ ...Array(126).fill(1), 1, 0 ])).toBe(`${"f".repeat(63)}b`)
})

test("fills the 64 parts also when there are fewer measures, or they don't divide", () => {
  expect(waveOf([ 1, 0 ])).toBe("f".repeat(32) + "0".repeat(32))
  expect(waveOf(Array(100).fill(0.5))).toBe("f".repeat(64))
  expect(waveOf(Array(24000).fill(0.5))).toBe("f".repeat(64))
})

test("draws silence as 64 zeros", () => {
  expect(waveOf(Array(500).fill(0))).toBe("0".repeat(64))
  expect(waveOf([])).toBe("0".repeat(64))
})

test("joins neighbours for a narrow place, and keeps the loudest", () => {
  const wave = `0f${"0".repeat(61)}3`
  expect(joined(wave, 64)).toHaveLength(64)
  expect(joined(wave, 100)).toHaveLength(64)
  expect(joined(wave, 16)).toEqual([ 1, ...Array(14).fill(0), 0.2 ])
  expect(joined(wave, 25)).toHaveLength(25)
  expect(joined(wave, 25)[0]).toBe(1)
  expect(joined(wave, 0)).toEqual([])
})

test("measures each moment once, however late it is asked", () => {
  // 1000 samples in a second, and each one says when it was.
  const heard = (until: number) => Float32Array.from({ length: 400 }, (_, i) => until - 400 + i < 100 ? 0 : 0.5)
  const sound = new Sound(1000)
  expect(sound.add(heard(100), 100)).toBe(0)
  expect(sound.add(heard(200), 200)).toBeCloseTo(0.5)
  expect(sound.powers).toEqual([ 0, 0, 0, 0, 0.25, 0.25, 0.25, 0.25 ])
  // The page was busy for longer than the samples last.
  sound.add(heard(1000), 1000)
  expect(sound.powers).toHaveLength(40)
  expect(sound.loudest).toBeCloseTo(0.5)
  expect(sound.wave).toMatch(/^0{6}[^f]?f+$/)
})
