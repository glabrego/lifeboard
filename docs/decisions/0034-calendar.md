# 0034. Give the calendar its own tab, with how busy each day is

- Status: Accepted, amended by [0035](0035-calendar-that-follows-the-list.md)
- Date: 2026-12-29

## Context

Events were listed at the top of the tasks tab (0020). On a day with many of them, the tasks
started below the end of the screen. Only today and the next seven days could be seen, so
Lifeboard couldn't answer whether a week, or a month, was full.

The bar had a free place since coffees and workouts left it (0031).

## Decision

What he approved, on a mockup with his own events:

- **Calendário is a tab, between Tarefas and Conversas.** The tasks tab has only tasks. This
  takes the place of the first point of 0020. The line above the log has one link for each.
- **The tab shows a month, and the color of each day is stronger the more hours are taken.**
  The number of hours is written in the day too. A tap on a day lists its events below the
  month, or beside it from 1000 px.
- **Only the calendars that take his time count.** The events of the others, such as holidays
  and races, are listed without changing the color.
- **Events at the same time count once.**
- **An event that takes the whole day is a dot, and adds no hours.** It is usually a day off or
  a birthday, and a holiday would look like the busiest day of the month.
- **The scale is fixed:** nothing, up to 2, 4 and 6 hours, and 7 or more. The same color means the
  same in every month.
- **The week starts on Sunday**, as in his Google Calendar.

Technical choices of ours:

- `calendars.counts` says whether a calendar takes his time. It starts on for the main one and
  for the ones that only share when he is busy, and he can change each one in the settings.
  Google can't tell: it says that a calendar of races is his, with the same permissions as
  the main one.
- The hours are added on the device, in its time zone, from the events it already has. Nothing
  new is stored, and it works offline.
- The color follows the rounded number that is written in the day, so the same number never has
  two colors.
- An event with times that takes a whole day, such as an absence at work, is a dot too.
- Days before the first event known, or further ahead than Lifeboard reads (180 days), can't be
  chosen. Without a color they would look free.
- The chosen day and month are kept while he looks at an event, and forgotten when he goes to
  any other screen. The address is always the same, so choosing days doesn't fill the history.

Rejected:

- **Drawing in each day the hours when he is busy.** It shows whether a morning is free, but
  can't be read at a glance, which is what the month is for.
- **A scale that adapts to the busiest day of the month.** A calm month would look full.
- **More tabs after this one.** Five are as many as fit on a phone (0018).

## Consequences

- The next seven days aren't in one list anymore. Each day is one tap away.
- A day with many short events and a day with one long event can have the same color.
- Calendars that he follows from now on don't count until he says so, except the ones that only
  share when he is busy.
