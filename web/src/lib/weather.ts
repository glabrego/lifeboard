import type { Copy } from "./db"

export interface ForecastHour { starts_at: string, temperature: number, chance: number, mm: number, code: number }
export interface Forecast { city: string, read_at: string | null, hours: ForecastHour[] }

const HOUR = 60 * 60 * 1000
const SHOWN = 12
// Dry hours between two rains that still count as the same one.
const PAUSE = 2

// The next hours, starting with the current one. Nothing when the forecast is so
// old that it doesn't cover them all.
export function nextHours(forecast: Copy["forecast"], now: number): ForecastHour[] {
  const hours = forecast?.hours.filter((hour) => Date.parse(hour.starts_at) > now - HOUR).slice(0, SHOWN) ?? []
  return hours.length === SHOWN ? hours : []
}

export const hourOf = (iso: string) => new Date(iso).getHours()

const likely = (hour: ForecastHour) => hour.chance >= 50
const wet = (hour: ForecastHour) => likely(hour) && hour.mm >= 0.1
export const heavy = (hour: ForecastHour) => wet(hour) && hour.mm >= 2.5
const snow = ({ code }: ForecastHour) => (code >= 71 && code <= 77) || code === 85 || code === 86

function kind(hours: ForecastHour[]): string {
  const most = Math.max(...hours.map((hour) => hour.mm))
  if (hours.some((hour) => wet(hour) && hour.code >= 95)) return "trovoada"
  if (hours.some((hour) => wet(hour) && snow(hour))) return "neve"
  return most >= 7.6 ? "chuva forte" : most >= 2.5 ? "chuva" : "chuva fraca"
}

const from = (hour: number) => hour === 0 ? "da meia-noite" : hour === 1 ? "da 1h" : `das ${hour}h`
const at = (hour: number) => hour === 0 ? "à meia-noite" : hour === 1 ? "à 1h" : `às ${hour}h`
const until = (hour: number) => hour === 0 ? "até a meia-noite" : hour === 1 ? "até a 1h" : `até as ${hour}h`

// "chuva fraca das 15h às 19h"
export function rain(hours: ForecastHour[]): string {
  const spells: { first: number, last: number }[] = []
  hours.forEach((hour, i) => {
    if (!wet(hour)) return
    const spell = spells.at(-1)
    if (spell && i - spell.last <= PAUSE + 1) spell.last = i
    else spells.push({ first: i, last: i })
  })
  const [ spell, next ] = spells
  if (!spell) return hours.some(likely) ? "pode garoar" : `sem chuva nas próximas ${SHOWN}h`

  const what = kind(hours.slice(spell.first, spell.last + 1))
  const start = hourOf(hours[spell.first]!.starts_at)
  const end = (hourOf(hours[spell.last]!.starts_at) + 1) % 24
  const now = spell.first === 0, on = spell.last === hours.length - 1
  if (now && on) return `${what} nas próximas ${SHOWN}h`
  if (on) return `${what} a partir ${from(start)}`

  const first = now ? `${what} ${until(end)}` : `${what} ${from(start)} ${at(end)}`
  if (!next) return first
  const then = kind(hours.slice(next.first, next.last + 1))
  return `${first}, ${then === what ? "e volta" : then} ${at(hourOf(hours[next.first]!.starts_at))}`
}
