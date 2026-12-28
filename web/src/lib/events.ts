import { dayAndDate, daysBefore, heading, isoDate } from "./dates"
import type { Calendar, CalendarEvent, EventEdit } from "./db"

// An event as it is shown: what he wrote goes over what comes from Google, and
// the times are in the time zone of the device.
export interface Appointment {
  id: number
  title: string
  location: string | null
  note: string | null
  date: string
  lastDate: string
  time: string | null // Nothing when it takes the whole day.
  endTime: string | null
  startsAt: number
  endsAt: number
  calendar: string
  busy: boolean
  repeats: boolean
  event: CalendarEvent
  edits: { series?: EventEdit, day?: EventEdit }
}

const pad = (number: number) => String(number).padStart(2, "0")
const clock = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`
// A date alone would be read as UTC.
const local = (text: string) => new Date(text.includes("T") ? text : `${text}T00:00`)

// Every event with his edits, in order. In each field, what he wrote about a
// day wins over what he wrote about the series.
export function withEdits(events: CalendarEvent[], calendars: Calendar[], edits: EventEdit[]): Appointment[] {
  const byId = new Map(calendars.map((calendar) => [ calendar.id, calendar ]))
  const key = (calendar: number, series: string, day: string | null) => JSON.stringify([ calendar, series, day ])
  const written = new Map(edits.map((edit) => [ key(edit.calendar_id, edit.series_id, edit.external_id), edit ]))

  return events.flatMap((event) => {
    const calendar = byId.get(event.calendar_id)
    if (!calendar) return []

    const series = written.get(key(event.calendar_id, event.series_id, null))
    const day = written.get(key(event.calendar_id, event.series_id, event.external_id))
    const [ starts, ends ] = [ local(event.starts_at), local(event.ends_at) ]
    return [ {
      id: event.id, note: day?.note ?? series?.note ?? null,
      title: day?.title ?? series?.title ?? event.title ?? (calendar.kind === "busy" ? "Ocupado" : "Sem título"),
      location: day?.location ?? series?.location ?? event.location,
      // The end isn't part of the event: at midnight, it is still the day before.
      date: isoDate(starts), lastDate: isoDate(new Date(Math.max(starts.getTime(), ends.getTime() - 1))),
      time: event.all_day ? null : clock(starts), endTime: event.all_day ? null : clock(ends),
      startsAt: starts.getTime(), endsAt: ends.getTime(),
      calendar: calendar.name, busy: calendar.kind === "busy", repeats: /_\d{8}(T\d{6}Z)?$/.test(event.external_id),
      event, edits: { series, day }
    } ]
  }).sort(inOrder)
}

// Whole days first, then by time.
const inOrder = (a: Appointment, b: Appointment) =>
  a.date.localeCompare(b.date) || Number(a.time !== null) - Number(b.time !== null) || a.startsAt - b.startsAt || a.endsAt - b.endsAt

const wholeDay = (event: Appointment, date: string) => event.time === null || (event.date < date && event.lastDate > date)

export const eventsOn = (events: Appointment[], date: string) =>
  events.filter((event) => event.date <= date && event.lastDate >= date)
    .sort((a, b) => Number(wholeDay(b, date)) - Number(wholeDay(a, date)) || a.startsAt - b.startsAt || a.endsAt - b.endsAt)

// The days after today that have something.
export const nextDays = (events: Appointment[], today: string, days: number) =>
  Array.from({ length: days }, (_, i) => daysBefore(today, -(i + 1)))
    .map((date) => ({ date, events: eventsOn(events, date) })).filter(({ events }) => events.length > 0)

// The time to show in the list of a day. One that started before only has an end.
export function timeOn(event: Appointment, date: string): string {
  if (wholeDay(event, date)) return "dia todo"
  return event.date < date ? `até ${event.endTime}` : event.time!
}

export function period(event: Appointment, today: string): string {
  const { date, lastDate, time, endTime } = event
  if (time === null) return date === lastDate ? `${heading(date, today)}, o dia todo` : `${heading(date, today)} a ${dayAndDate(lastDate)}`
  if (date === lastDate) return `${heading(date, today)}, ${time}${endTime === time ? "" : ` às ${endTime}`}`
  return `${heading(date, today)}, ${time}, até ${dayAndDate(isoDate(new Date(event.endsAt)))}, ${endTime}`
}

// What the form has about an event in Google. The end of whole days is the last
// one, as people say it.
export interface Fields { title: string, location: string, starts: string, ends: string }

export function fieldsOf(event: CalendarEvent): Fields {
  const input = (text: string) => { const date = new Date(text); return `${isoDate(date)}T${clock(date)}` }
  return {
    title: event.title ?? "", location: event.location ?? "",
    starts: event.all_day ? event.starts_at : input(event.starts_at), ends: event.all_day ? daysBefore(event.ends_at, 1) : input(event.ends_at)
  }
}

export type Content = Partial<Pick<CalendarEvent, "title" | "location" | "starts_at" | "ends_at">>

export const contentOf = ({ title, location, starts_at, ends_at }: CalendarEvent): Content => ({ title, location, starts_at, ends_at })

// Only what he changed, as the server expects it.
export function changesTo(event: CalendarEvent, fields: Fields): Content {
  const before = fieldsOf(event)
  const changes: Content = {}
  if (fields.title.trim() !== before.title.trim()) changes.title = fields.title
  if (fields.location.trim() !== before.location.trim()) changes.location = fields.location
  if (fields.starts !== before.starts) changes.starts_at = event.all_day ? fields.starts : new Date(fields.starts).toISOString()
  if (fields.ends !== before.ends) changes.ends_at = event.all_day ? daysBefore(fields.ends, -1) : new Date(fields.ends).toISOString()
  return changes
}

// When the event changed in Google while the form was open: what he hadn't
// touched follows it, and what he wrote stays.
export function rebase(fields: Fields, before: Fields, after: Fields): Fields {
  const pick = (name: keyof Fields) => fields[name] === before[name] ? after[name] : fields[name]
  return { title: pick("title"), location: pick("location"), starts: pick("starts"), ends: pick("ends") }
}

// Moving the start moves the end with it.
export function startAt(fields: Fields, starts: string): Fields {
  const length = local(fields.ends).getTime() - local(fields.starts).getTime()
  if (!starts || !(length >= 0)) return { ...fields, starts }
  const ends = local(starts).getTime() + length
  // Days have 23 or 25 hours when the clocks change, so dates aim at noon.
  if (!starts.includes("T")) return { ...fields, starts, ends: isoDate(new Date(ends + 12 * 3600000)) }
  return { ...fields, starts, ends: `${isoDate(new Date(ends))}T${clock(new Date(ends))}` }
}
