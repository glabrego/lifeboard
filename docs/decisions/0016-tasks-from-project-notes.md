# 0016. Show tasks from the notes of projects and areas

- Status: Accepted, amended by [0019](0019-complete-tasks-in-the-vault.md)
- Date: 2026-12-27

## Context

Tasks live in the vault, as lines with a checkbox in the notes of projects and
areas. They follow the format of the Tasks plugin for Obsidian, which shows the
ones for the day in the daily note.

Other notes also have checkboxes, such as meeting notes and old checklists.
Almost none of them have a date, and they aren't things to do today.

## Decision

- Only tasks in notes of projects and areas are read. Lifeboard looks at the
  type of the other notes in the same folder and keeps nothing about them.
- Lifeboard shows tasks and doesn't complete them. Data still flows only from
  the vault (0007).

```mermaid
erDiagram
  notes ||--o| projects : "is read into"
  projects |o--o{ projects : "area of"
  projects ||--o{ tasks : has

  projects { string name string kind integer area_id boolean archived }
  tasks { integer position text text text description string status string priority string recurrence date due_on date done_on }
  days { boolean day_off }
```

- An area is a project of another kind, because both are notes with tasks.
- Each time a routine is done is another task, as the plugin writes it.
- Tasks have a tab of their own. The home screen stays the timeline (0013), with
  one line above it saying how many are open.
- Past days show only what was done on them.
- On weekends and holidays, tasks of work are left out, and the screen says how
  many. Weekends are known from the date. Holidays come from the daily note,
  which already leaves those tasks out. The name of the area of work is a
  setting of the server.

## Consequences

- The history of each routine is available for charts.
- A task written in any other note doesn't appear.
- `day_off` describes the current day. The vault rewrites the queries of past
  daily notes, so it isn't a record of past holidays.
- Completing a task in Lifeboard means writing to the vault, and needs a new
  decision, including what happens offline.
