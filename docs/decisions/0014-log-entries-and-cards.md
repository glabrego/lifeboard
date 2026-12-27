# 0014. Store the log as entries and cards

- Status: Accepted
- Date: 2026-12-27

## Context

The daily log is Markdown: one bullet per entry, with a time, text, links to
other notes, tags, and sometimes cards with a place, a route or photos.

The first model kept each day as one row, with everything ready to draw in JSON
columns. The database couldn't answer questions about entries, other records
couldn't refer to one, and the back end decided how the front end shows things.

## Decision

Tables describe what was written, without JSON. The front end decides how to
show it.

```mermaid
erDiagram
  notes ||--o| days : "is read into"
  days ||--o{ log_entries : has
  log_entries ||--o{ log_entry_tags : has
  log_entries ||--o{ log_cards : has
  log_cards ||--o{ log_card_images : has
  images ||--o{ log_card_images : "is used in"

  days { date date string weather }
  log_entries { integer position string time text text }
  log_entry_tags { string name }
  log_cards { integer position string kind string title string subtitle string url text note boolean collapsed }
  log_card_images { integer position string theme }
  images { string path string digest integer width integer height }
```

- The text keeps its Markdown, because it has the links to other notes. The
  front end turns it into links, lists and code.
- `position` is the order in the note. Old entries have no time, and others
  share the same minute, so the time alone can't order them.
- `kind` is on the card, not on the entry, because an entry can have a place
  and a photo. An entry without cards is plain text. It isn't called `type`
  because Rails reserves that name for inheritance.
- `theme` separates the light and dark versions of a map, which have the same
  position.
- Only `#log/...` tags are stored, without the prefix. Other words with `#`
  are often names of channels, and stay in the text.
- An entry keeps its identity when its text or its time changes, but not both.
  Records made from an entry (0008) can refer to it.

## Consequences

- "Everything tagged as shopping in November" is an ordinary query.
- An edited entry is sent to the devices alone, not with its whole day.
- Any other client has to understand the Markdown in the text.
- Places, workouts and expenses don't have tables of their own yet. Each one
  gets its table when there is a screen that needs it.
- Changing the time and the text of an entry at once makes a new entry, and
  whatever referred to the old one has to be linked again.
