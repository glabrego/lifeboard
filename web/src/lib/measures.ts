import { daysBefore, weekday } from "./dates"
import type { Entry, FillUp, Reading, Workout } from "./db"
import type { LogDay } from "./log"

export interface Measured<T> { id: number, date: string, value: T }

// The entries that have a kind of number, oldest first.
export function measured<K extends "workout" | "fill_up" | "reading">(days: LogDay[], kind: K): Measured<NonNullable<Entry[K]>>[] {
  return days.flatMap((day) => day.entries.flatMap((entry) => {
    const value = entry[kind]
    return value ? [ { id: entry.id, date: day.date, value } ] : []
  }))
}

export interface Week {
  start: string
  workouts: number
  km: { ride: number, other: number }
  minutes: { ride: number, other: number }
}

// Distance and time per week, Monday to Sunday, ending in the current one.
export function weeks(workouts: Measured<Workout>[], today: string, count: number): Week[] {
  const monday = daysBefore(today, (weekday(today) + 6) % 7)
  return Array.from({ length: count }, (_, i) => {
    const start = daysBefore(monday, 7 * (count - 1 - i))
    const next = daysBefore(start, -7)
    const inWeek = workouts.filter(({ date }) => date >= start && date < next)
    const total = (ride: boolean, field: "distance_m" | "duration_s") => inWeek
      .filter(({ value }) => (value.kind === "ride") === ride)
      .reduce((sum, { value }) => sum + (value[field] ?? 0), 0)
    return {
      start, workouts: inWeek.length,
      km: { ride: total(true, "distance_m") / 1000, other: total(false, "distance_m") / 1000 },
      minutes: { ride: total(true, "duration_s") / 60, other: total(false, "duration_s") / 60 }
    }
  })
}

// Only full tanks have a consumption.
export const consumption = (fillUps: Measured<FillUp>[], count: number) =>
  fillUps.filter(({ value }) => value.km_per_liter !== null).slice(-count)
    .map(({ id, date, value }) => ({ id, date, value: value.km_per_liter! }))

// The book he was reading last, with the time spent on it.
export function currentBook(readings: Measured<Reading>[]) {
  const last = readings.at(-1)
  if (!last) return undefined

  const { book, percent } = last.value
  const minutes = readings.filter(({ value }) => value.book === book).reduce((sum, { value }) => sum + (value.minutes ?? 0), 0)
  return { book, percent, date: last.date, minutes }
}

export function duration(exact: number): string {
  const minutes = Math.round(exact)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`
}
