# 0007. Keep the Obsidian vault as the source of truth

- Status: Accepted, amended by [0019](0019-complete-tasks-in-the-vault.md)
- Date: 2026-12-27

## Context

Tasks, the daily log, coffee, reading and car records already live in an
Obsidian vault. Letting Lifeboard own a copy would create two places to
update and conflicts to resolve.

## Decision

The vault is independent of Lifeboard and stays the source of truth for
everything recorded in it. Nothing moves out of it because Lifeboard exists:
notes, tables and tasks keep working in Obsidian as they do today.

Data flows one way, from the vault to the database. Lifeboard stores only what
it derives from the notes, plus history it needs for charts. When the two
disagree, the vault wins. The first version doesn't write to the vault.

## Consequences

- Data derived from the vault can be deleted and rebuilt at any time.
- Corrections are made in the note, and Lifeboard picks them up. There is no
  form for recording data in Lifeboard at first.
- Lifeboard depends on the format of the notes. A change in format can break
  a reader, so readers need tests with made-up notes.
- Checking off a task from Lifeboard isn't possible at first. Allowing it
  requires a new record on how to write safely alongside Obsidian Sync.
