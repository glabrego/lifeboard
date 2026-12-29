// Dates without a time are kept as YYYY-MM-DD, which also sorts correctly.
export function isoDate(date: Date): string {
  const pad = (number: number) => String(number).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function daysBefore(iso: string, days: number): string {
  const [ year, month, day ] = iso.split("-").map(Number) as [ number, number, number ]
  return isoDate(new Date(year, month - 1, day - days))
}

// Sunday is 0.
export function weekday(iso: string): number {
  const [ year, month, day ] = iso.split("-").map(Number) as [ number, number, number ]
  return new Date(year, month - 1, day).getDay()
}

export const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

// "seg, 28/12"
export function dayAndDate(iso: string): string {
  const [ year, month, day ] = iso.split("-").map(Number) as [ number, number, number ]
  return `${new Date(year, month - 1, day).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}, ${shortDate(iso)}`
}

// The same, with the year when it isn't the current one.
export const dayAndYear = (iso: string, today: string) =>
  dayAndDate(iso) + (iso.slice(0, 4) === today.slice(0, 4) ? "" : `/${iso.slice(0, 4)}`)

// Kept, because the calendar writes hundreds of dates at once and making one is slow. In
// UTC, or they would stay in the time zone that the device had when they were made.
const longDate = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
const longDateAndYear = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

// Says the year only when it isn't the current one.
export function heading(iso: string, today = iso): string {
  const text = (iso.slice(0, 4) === today.slice(0, 4) ? longDate : longDateAndYear).format(new Date(`${iso}T00:00Z`))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// "2030-12" and 1 as "2031-01".
export function monthsAfter(month: string, months: number): string {
  const [ year, number ] = month.split("-").map(Number) as [ number, number ]
  return isoDate(new Date(year, number - 1 + months)).slice(0, 7)
}

// "2030-01" as "Janeiro de 2030".
export function monthName(month: string): string {
  const [ year, number ] = month.split("-").map(Number) as [ number, number ]
  const text = new Date(year, number - 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function dateTime(iso: string): string {
  return new Date(iso)
    .toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
}
