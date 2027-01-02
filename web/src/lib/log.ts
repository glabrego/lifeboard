import type { Card, CardImage, Rating, Day, Entry } from "./db"

export interface LogDay extends Day { entries: Entry[] }

// The days in order, each with its entries in the order of the note.
export function assemble(days: Day[], entries: Entry[]): LogDay[] {
  const byDay = Map.groupBy(entries, (entry) => entry.day_id)
  return days
    .map((day) => ({ ...day, entries: (byDay.get(day.id) ?? []).sort((a, b) => a.position - b.position) }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

// The closest days with something in the log, before and after a date.
export function neighbours(days: LogDay[], date: string): { before?: LogDay, after?: LogDay } {
  return {
    before: days.findLast((day) => day.date < date && day.entries.length > 0),
    after: days.find((day) => day.date > date && day.entries.length > 0)
  }
}

export const dayPath = (date: string, today: string) => date === today ? "/" : `/dias/${date}`

// The images of a card, each with its version for the dark theme, if any.
export function pictures(card: Card): { image: CardImage, dark?: CardImage }[] {
  return card.images.filter((image) => image.theme !== "dark").map((image) => ({
    image, dark: card.images.find((other) => other.theme === "dark" && other.position === image.position)
  }))
}

export const RATINGS: Record<Rating, string> = { disliked: "Não gostei", decent: "Razoável", liked: "Gostei", loved: "Amei" }

// Every image of the log, latest days first.
export function digests(days: LogDay[]): string[] {
  return days.toReversed().flatMap((day) =>
    day.entries.flatMap((entry) => entry.cards.flatMap((card) => card.images.map((image) => image.digest))))
}

// Tags are written without accents in the vault.
const NAMES: Record<string, string> = { cafe: "café", saude: "saúde" }

export function tagName(tag: string): string {
  if (!tag.startsWith("log/")) return `#${tag}`
  const name = tag.slice(4)
  return NAMES[name] ?? name
}
