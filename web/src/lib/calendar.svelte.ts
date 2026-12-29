import { covers, monthOf } from "./calendar"
import { monthsAfter } from "./dates"
import type { Appointment } from "./events"

// Which day and month the calendar shows. It is kept while he looks at an event, to
// come back to the same place.
class CalendarView {
  // Nothing while it is today, which then changes at midnight.
  #day = $state<string>()
  // Nothing while it is the month of that day.
  #month = $state<string>()

  day(today: string) { return this.#day ?? today }
  month(today: string) { return this.#month ?? monthOf(this.day(today)) }

  choose(day: string) {
    this.#day = day
    this.#month = undefined
  }

  // The chosen day stays, so he can look around and return to it.
  turn(months: number, today: string) { this.#month = monthsAfter(this.month(today), months) }

  showDayOf(event: Appointment, today: string) {
    if (!covers(event, this.day(today))) this.choose(event.date)
  }

  reset() {
    this.#day = undefined
    this.#month = undefined
  }
}

export const calendar = new CalendarView()
