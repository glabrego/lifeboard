import { daysBefore } from "./dates"
import type { Brew, Coffee } from "./db"

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 })
const NBSP = "\u00A0"

const quantity = (value: number | null, unit: string) => value === null ? null : number.format(value) + NBSP + unit

export const fullName = (coffee: Coffee) => [ coffee.name, coffee.package ].filter(Boolean).join(", ")

export const count = (total: number, one: string, many: string) => `${number.format(total)} ${total === 1 ? one : many}`

export function brewNumbers(brew: Brew): string {
  return [
    brew.clicks === null ? brew.grind : `${brew.clicks} cliques`, brew.duration, quantity(brew.dose_g, "g"),
    quantity(brew.water_ml, "ml"), quantity(brew.temperature_c, "°C")
  ].filter(Boolean).join(`${NBSP}· `)
}

// Oldest first. Brews of the same day follow the order of the note.
export const inOrder = (a: Brew, b: Brew) =>
  a.date.localeCompare(b.date) || a.coffee_id - b.coffee_id || a.position - b.position

export function lastDays(brews: Brew[], today: string, days: number) {
  return Array.from({ length: days }, (_, i) => {
    const date = daysBefore(today, days - 1 - i)
    return { date, brews: brews.filter((brew) => brew.date === date).length }
  })
}

export interface Filter { method: string, days: number }

export function filterBrews(brews: Brew[], { method, days }: Filter, today: string): Brew[] {
  const since = days ? daysBefore(today, days - 1) : ""
  return brews.filter((brew) => (!method || brew.method === method) && brew.date >= since)
}

// The methods in use, most frequent first.
export function methods(brews: Brew[]): string[] {
  const totals = new Map<string, number>()
  for (const { method } of brews) totals.set(method, (totals.get(method) ?? 0) + 1)
  return [ ...totals ].sort((a, b) => b[1] - a[1]).map(([ method ]) => method)
}

// Fits a phone without scrolling, so the latest brew is always in sight.
export const CHART = { width: 340, height: 112, margin: 20, maxStep: 58, label: 40, top: 26, plot: 56 }

// How the grind changed from one brew to the next.
export function grindPoints(brews: Brew[]) {
  const known = brews.filter((brew) => brew.clicks !== null) as (Brew & { clicks: number })[]
  if (known.length < 2) return []

  const clicks = known.map((brew) => brew.clicks)
  const low = Math.min(...clicks)
  const range = Math.max(...clicks) - low
  const step = Math.min((CHART.width - 2 * CHART.margin) / (known.length - 1), CHART.maxStep)
  const labelsEvery = Math.ceil(CHART.label / step)

  return known.map((brew, i) => ({
    brew, clicks: brew.clicks,
    x: Math.round((CHART.margin + i * step) * 10) / 10,
    y: Math.round((CHART.top + (range ? 1 - (brew.clicks - low) / range : 0.5) * CHART.plot) * 10) / 10,
    last: i === known.length - 1,
    dated: (known.length - 1 - i) % labelsEvery === 0
  }))
}
