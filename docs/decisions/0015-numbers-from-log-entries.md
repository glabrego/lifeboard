# 0015. Read the numbers for the charts from log entries

- Status: Proposed
- Date: 2026-12-27

## Context

The second section of the home screen shows charts: movement, coffee, fuel
consumption and reading. Coffee has its own table in the vault (0007). The
others are only written in the daily log, in lines whose format is fixed by the
rules he uses to write it.

## Decision

- Rails reads the numbers from the text of the entry, by tag: workouts,
  fill-ups and how far a book is. No agent is involved, because the format is
  fixed (0007).
- Each subject has its own table, linked to the entry it came from:

```mermaid
erDiagram
  log_entries ||--o| workouts : "may have"
  log_entries ||--o| fill_ups : "may have"
  log_entries ||--o| readings : "may have"

  workouts { string kind integer distance_m integer duration_s }
  fill_ups { decimal liters decimal total decimal price_per_liter integer odometer_km decimal km_per_liter }
  readings { string book integer percent integer minutes }
```

- The numbers are the ones he wrote. Consumption isn't recalculated, because
  the entry already accounts for partial tanks.
- A line that doesn't follow the format has no numbers, and is still shown in
  the timeline.
- The front end adds up and draws, from the copy on the device.

## Consequences

- Charts work offline and change as soon as an entry does.
- Workouts that aren't in the log aren't in the charts. When Lifeboard talks to
  Strava by itself (0004), this has to be revisited.
- Changing the way a line is written in the log can take it out of a chart.
