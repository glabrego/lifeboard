# 0020. Show and edit events from Google Calendar

- Status: Accepted
- Date: 2026-12-27

## Context

The day has appointments as well as tasks. They are in two Google calendars: a
personal one, with every detail, and one of work, which is shared outside the
company only as free or busy. That one has times, but no titles or places, and
nothing in it can be changed from outside.

Google sends either every event of a period or only what changed since a token.
The token can't be limited to a period, expires, and doesn't bring the days of a
series that enter the period as time passes.

## Decision

- Today's events come first in the tasks tab, with the next seven days folded
  below them. The home screen only counts them, in the line it already had.
- Lifeboard has its own client in Google Cloud and its own permission (0004),
  limited to events and to the list of calendars. The client, its secret and the
  refresh token are encrypted (0006). Access tokens are never stored.
- What belongs to Google is changed in Google. What Google doesn't have, or
  doesn't let him change, is written in Lifeboard and stays there.

```mermaid
erDiagram
  calendars ||--o{ events : has
  calendars ||--o{ event_edits : "written about"
  events }o..o{ event_edits : "same series_id"

  calendars { string name string external_id string kind boolean followed string sync_token datetime read_in_full_at }
  events { string external_id string series_id string title datetime starts_at datetime ends_at boolean all_day string location }
  event_edits { string series_id string external_id string title string location text note }
```

Reading:

- Every five minutes, only what changed. Once a day, or when the token expires,
  the whole period again: 365 days back and 180 ahead.
- An event keeps its id. One cancelled in Google is removed, and one that gets
  older than the period stays as history. An answer that is empty, failed or cut
  short removes nothing.
- `series_id` is the iCalUID, because it is the only thing that days of the same
  series have in common in a calendar that is only free or busy.
- All-day events are dates. They are kept as midnight in UTC, sent to devices as
  dates, and end on the day after the last one, as in Google.

Editing:

- An edit is about a whole series or, with an `external_id`, about one day. In
  each field, the day wins. Edits refer to the ids of Google and not to the
  event, so they are still there if it disappears and returns.
- In calendars with details, the title, the times and the place are changed in
  Google and only the note is an edit. Lifeboard reads the event first, compares
  it with what the device showed, and refuses if it is different.
- Times change one day at a time. Guests are always told.
- Events are neither created nor deleted.
- The search (0018) covers events too, with his edits. Days of a series that say
  the same are one result, and times that are only busy aren't results.

## Consequences

- Titles of work written here are stored only in Lifeboard, on the server and on
  each device. They can't be rebuilt from a source, so they need the backup.
- When Google splits a series, for example by changing "this and following
  events", the new part may get another iCalUID and need its title again.
- While the project in Google Cloud is in testing, permissions last seven days.
  It has to be published, even with one user.
- Disconnecting removes the permission and the events. Edits stay for when he
  connects again.
- Changing an event needs the server and Google. Reading needs neither.
