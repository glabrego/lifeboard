import type { Appointment } from "./events"

export interface Place {
  day: string // The one at the top of the list.
  offset: number // How much of it has gone up, in px.
  folded: boolean
}

// Where he was in the calendar, to come back to it from an event.
class CalendarView {
  // Nothing before he opens it, and it opens today.
  place: Place | undefined

  // From the search there is no place to go back to.
  showDayOf(event: Appointment) { this.place ??= { day: event.date, offset: 0, folded: false } }

  reset() { this.place = undefined }
}

export const calendar = new CalendarView()
