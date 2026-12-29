import { daysBefore, weekday } from "./dates"
import { eventsOn, wholeDay, type Appointment } from "./events"

// As far ahead as the server reads from Google: see Google::Reader.
const AHEAD = 180

// The weeks of a month, from Sunday, with the days of other months that complete them.
export function weeksOf(month: string): string[] {
  const [ year, number ] = month.split("-").map(Number) as [ number, number ]
  const first = `${month}-01`
  const before = weekday(first)
  const days = new Date(year, number, 0).getDate()
  return Array.from({ length: Math.ceil((before + days) / 7) * 7 }, (_, i) => daysBefore(first, before - i))
}

// The days that Lifeboard knows about. Outside them, a day without events isn't a free day.
export function known(events: Appointment[], today: string): { first: string, last: string } {
  const first = events[0]?.date ?? today
  return { first: first < today ? first : today, last: daysBefore(today, -AHEAD) }
}

export interface Day { date: string, events: Appointment[], minutes: number, whole: boolean }

export function dayOf(events: Appointment[], date: string): Day {
  const on = eventsOn(events, date)
  return { date, events: on, minutes: minutesTaken(on, date), whole: on.some((event) => wholeDay(event, date)) }
}

// Events at the same time count once. What takes the whole day doesn't count: it is
// usually a day off or a birthday, and not hours of appointments.
function minutesTaken(events: Appointment[], date: string): number {
  const [ from, to ] = [ date, daysBefore(date, -1) ].map((day) => new Date(`${day}T00:00`).getTime()) as [ number, number ]
  let [ taken, until ] = [ 0, from ]
  const timed = events.filter((event) => event.counts && !wholeDay(event, date)).sort((a, b) => a.startsAt - b.startsAt)
  for (const { startsAt, endsAt } of timed) {
    const end = Math.min(endsAt, to)
    taken += Math.max(0, end - Math.max(startsAt, until))
    until = Math.max(until, end)
  }
  return Math.round(taken / 60000)
}

// How strong the color is, from 0 to 4. It follows the hours as they are shown, so
// the same number never has two colors.
export function level(minutes: number): number {
  if (minutes === 0) return 0
  return Math.min(4, Math.max(1, Math.ceil(Math.round(minutes / 60) / 2)))
}

// "5h", or "45m" for less than an hour.
export const short = (minutes: number) => minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`

// "6h10"
export function hours(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)}h${minutes % 60 ? String(minutes % 60).padStart(2, "0") : ""}`
}

export const monthOf = (date: string) => date.slice(0, 7)
export const covers = ({ date, lastDate }: Appointment, day: string) => date <= day && lastDate >= day
