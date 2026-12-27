# 0007. Keep the Obsidian vault as the source of truth

- Status: Proposed
- Date: 2026-12-27

## Context

Tasks, the daily log, coffee, reading and car records already live in an
Obsidian vault. Letting Lifeboard own a copy would create two places to
update and conflicts to resolve.

## Decision

The vault stays the source of truth for everything recorded in it. Lifeboard
reads the notes and stores only what it derives from them, plus history it
needs for charts. The first version doesn't write to the vault.

## Consequences

- Data derived from the vault can be deleted and rebuilt at any time.
- Lifeboard depends on the format of the notes. A change in format can break
  a reader, so readers need tests with made-up notes.
- Checking off a task from Lifeboard isn't possible at first. Allowing it
  requires a new record on how to write safely alongside Obsidian Sync.
