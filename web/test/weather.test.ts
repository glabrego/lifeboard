import { expect, test } from "vitest"
import { nextHours, rain, type ForecastHour } from "../src/lib/weather"

// From 14h on, one hour for each amount of rain.
const hours = (amounts: number[], extra: Partial<ForecastHour> = {}, start = 14): ForecastHour[] =>
  amounts.map((mm, i) => ({ starts_at: new Date(2030, 0, 10, start + i).toISOString(), temperature: 20, chance: mm ? 80 : 10, mm, code: mm ? 61 : 1, ...(mm ? extra : {}) }))
const dry = (count: number) => Array<number>(count).fill(0)
const wet = (count: number, mm = 0.4) => Array<number>(count).fill(mm)

test("says when it rains", () => {
  expect(rain(hours(dry(12)))).toBe("sem chuva nas próximas 12h")
  expect(rain(hours(wet(12)))).toBe("chuva fraca nas próximas 12h")
  expect(rain(hours([ ...wet(3), ...dry(9) ]))).toBe("chuva fraca até as 17h")
  expect(rain(hours([ ...dry(4), ...wet(8, 3) ]))).toBe("chuva a partir das 18h")
  expect(rain(hours([ ...dry(1), ...wet(4, 9), ...dry(7) ]))).toBe("chuva forte das 15h às 19h")
})

test("joins short pauses and tells when the rain comes back", () => {
  expect(rain(hours([ ...wet(2), ...dry(2), ...wet(1), ...dry(7) ]))).toBe("chuva fraca até as 19h")
  expect(rain(hours([ ...wet(1), ...dry(5), ...wet(2), ...dry(4) ]))).toBe("chuva fraca até as 15h, e volta às 20h")
  expect(rain(hours([ ...wet(1), ...dry(5), ...wet(2, 5), ...dry(4) ]))).toBe("chuva fraca até as 15h, chuva às 20h")
})

test("speaks of hours around midnight as people do", () => {
  expect(rain(hours([ ...dry(1), ...wet(2), ...dry(9) ], {}, 23))).toBe("chuva fraca da meia-noite às 2h")
  expect(rain(hours([ ...wet(2), ...dry(10) ], {}, 23))).toBe("chuva fraca até a 1h")
  expect(rain(hours([ ...dry(2), ...wet(2), ...dry(8) ], {}, 20))).toBe("chuva fraca das 22h à meia-noite")
})

test("tells thunderstorms and snow apart, and doesn't call an almost dry hour rain", () => {
  expect(rain(hours(wet(12), { code: 95 }))).toBe("trovoada nas próximas 12h")
  expect(rain(hours(wet(12), { code: 73 }))).toBe("neve nas próximas 12h")
  expect(rain(hours(dry(12)).map((hour) => ({ ...hour, chance: 70 })))).toBe("pode garoar")
  expect(rain(hours(wet(12), { chance: 30 }))).toBe("sem chuva nas próximas 12h")
})

test("starts at the current hour, and gives up when the forecast is too old", () => {
  const forecast = { city: "Vila Inventada", read_at: null, hours: hours(dry(48)) }
  const now = new Date(2030, 0, 10, 16, 59).getTime()
  expect(nextHours(forecast, now).map((hour) => new Date(hour.starts_at).getHours())).toEqual([ 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3 ])
  expect(nextHours(forecast, now + 34 * 60 * 60 * 1000)).toHaveLength(12)
  expect(nextHours(forecast, now + 35 * 60 * 60 * 1000)).toEqual([])
  expect(nextHours(null, now)).toEqual([])
  expect(nextHours(undefined, now)).toEqual([])
})
