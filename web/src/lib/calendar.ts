import { daysBefore, weekday } from "./dates"
import { eventsOn, wholeDay, type Appointment } from "./events"

// As far as the server reads from Google: see Google::Reader.
const BEHIND = 365
const AHEAD = 180

// From Sunday, with nothing in the place of the days before the first one.
export function weeksOf(days: Day[]): (Day | undefined)[][] {
  const all = [ ...Array<undefined>(days[0] ? weekday(days[0].date) : 0), ...days ]
  return Array.from({ length: Math.ceil(all.length / 7) }, (_, week) => all.slice(week * 7, week * 7 + 7))
}

// The days that Lifeboard knows about. Outside them, a day without events isn't a free day.
export function known(events: Appointment[], today: string): { first: string, last: string } {
  const [ first, limit ] = [ events[0]?.date ?? today, daysBefore(today, BEHIND) ]
  return { first: first > today ? today : first < limit ? limit : first, last: daysBefore(today, -AHEAD) }
}

export interface Day { date: string, events: Appointment[], minutes: number, whole: boolean }

export function dayOf(events: Appointment[], date: string): Day {
  const on = eventsOn(events, date)
  return { date, events: on, minutes: minutesTaken(on, date), whole: on.some((event) => wholeDay(event, date)) }
}

// Every day that is known, also the ones without events.
export function daysOf(events: Appointment[], today: string): Day[] {
  const { first, last } = known(events, today)
  const on = new Map<string, Appointment[]>()
  for (let date = first; date <= last; date = daysBefore(date, -1)) on.set(date, [])
  for (const event of events) {
    for (let date = event.date < first ? first : event.date; date <= event.lastDate && date <= last; date = daysBefore(date, -1)) on.get(date)!.push(event)
  }
  return Array.from(on, ([ date, events ]) => dayOf(events, date))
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
