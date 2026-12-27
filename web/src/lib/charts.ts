// Fits a phone without scrolling, so the latest value is always in sight.
export const CHART = { width: 340, height: 112, margin: 20, maxStep: 58, label: 40, top: 26, plot: 56 }

const rounded = (number: number) => Math.round(number * 10) / 10

export interface Value { id: number, date: string, value: number }

// A line from one value to the next, evenly spaced. One value isn't a line.
export function linePoints(values: Value[]) {
  if (values.length < 2) return []

  const low = Math.min(...values.map(({ value }) => value))
  const range = Math.max(...values.map(({ value }) => value)) - low
  const step = Math.min((CHART.width - 2 * CHART.margin) / (values.length - 1), CHART.maxStep)
  const labelsEvery = Math.ceil(CHART.label / step)

  return values.map((value, i) => ({
    ...value,
    x: rounded(CHART.margin + i * step),
    y: rounded(CHART.top + (range ? 1 - (value.value - low) / range : 0.5) * CHART.plot),
    last: i === values.length - 1,
    dated: (values.length - 1 - i) % labelsEvery === 0
  }))
}

export const BARS = { width: 340, height: 124, gap: 5, top: 16, plot: 88 }

// Stacked bars, the first part at the bottom.
export function bars(columns: number[][]) {
  const highest = Math.max(...columns.map((parts) => parts.reduce((sum, part) => sum + part, 0)), 1)
  const width = (BARS.width - BARS.gap * (columns.length - 1)) / columns.length

  return columns.map((parts, i) => {
    let bottom = BARS.top + BARS.plot
    const drawn = parts.map((part) => {
      const height = part / highest * BARS.plot
      bottom -= height
      return { y: rounded(bottom), height: rounded(height) }
    })
    return { x: rounded(i * (width + BARS.gap)), width: rounded(width), top: rounded(bottom), parts: drawn }
  })
}
